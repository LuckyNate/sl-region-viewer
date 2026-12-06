package com.luckynate.slregionviewer.net

import android.util.Base64
import android.webkit.JavascriptInterface
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.DatagramPacket
import java.net.DatagramSocket
import java.net.HttpURLConnection
import java.net.InetAddress
import java.net.SocketException
import java.net.SocketTimeoutException
import java.net.URL
import java.util.ArrayDeque

/**
 * The socket and the login, which the page cannot do for itself.
 *
 * A web view has no UDP and no way past a cross-origin image of a login reply, so
 * both live here and everything else — what the bytes mean, which message is
 * which, when to move — stays in `public/net/lludp.js`, where it can be run and
 * tested without a phone.
 *
 * That makes this class deliberately narrow: log in, hold one datagram socket,
 * and hand every packet to the page as base64. Four calls and an event queue.
 *
 * The page polls rather than being called back. A view that is busy, paused or
 * rebuilding cannot lose a packet to a missed callback; it catches up on the
 * next frame.
 */
class SimBridge {

    private val events = ArrayDeque<JSONObject>()
    private val lock = Any()

    @Volatile
    private var running = false

    @Volatile
    private var socket: DatagramSocket? = null

    @Volatile
    private var target: InetAddress? = null

    @Volatile
    private var targetPort = 0

    @Volatile
    private var phase = "idle"

    private var worker: Thread? = null

    private fun emit(map: JSONObject) {
        synchronized(lock) {
            // A page that has stopped polling must not grow this without bound.
            if (events.size > 4000) events.removeFirst()
            events.addLast(map)
        }
    }

    private fun event(type: String) = JSONObject().put("type", type)

    /**
     * Log in and open the circuit. Returns at once: the login and the socket run
     * on their own thread, and what happens arrives through [poll].
     */
    @JavascriptInterface
    fun open(config: String): String {
        if (running) return "already-open"
        val json = JSONObject(config)
        val host = json.optString("host")
        val port = json.optInt("port", 9000)
        val first = json.optString("first")
        val last = json.optString("last")
        val passwd = json.optString("passwd")
        if (host.isEmpty() || first.isEmpty() || last.isEmpty()) return "missing-fields"

        running = true
        phase = "logging-in"
        worker = Thread { run(host, port, first, last, passwd) }.also {
            it.isDaemon = true
            it.start()
        }
        return "opening"
    }

    @JavascriptInterface
    fun send(base64: String) {
        val sock = socket ?: return
        val address = target ?: return
        val bytes = try {
            Base64.decode(base64, Base64.NO_WRAP)
        } catch (err: IllegalArgumentException) {
            return
        }
        val packet = DatagramPacket(bytes, bytes.size, address, targetPort)
        try {
            sock.send(packet)
        } catch (_: Exception) {
            // A closed socket or a full buffer: the frame after this one will try again.
        }
    }

    /** Everything that has happened since the last call, as a JSON array. */
    @JavascriptInterface
    fun poll(): String {
        val batch = JSONArray()
        synchronized(lock) {
            while (events.isNotEmpty()) batch.put(events.removeFirst())
        }
        return batch.toString()
    }

    @JavascriptInterface
    fun close() {
        running = false
        phase = "closed"
        try {
            socket?.close()
        } catch (_: Exception) {
        }
        socket = null
    }

    @JavascriptInterface
    fun status(): String = JSONObject().put("status", phase).toString()

    // -----------------------------------------------------------------------

    private fun run(host: String, port: Int, first: String, last: String, passwd: String) {
        try {
            val creds = login(host, port, first, last, passwd)
            val simIp = creds.getString("simIp")
            targetPort = creds.getInt("simPort")
            target = InetAddress.getByName(simIp)
            phase = "in-region"
            emit(creds.put("type", "login"))

            val sock = DatagramSocket()
            socket = sock
            sock.soTimeout = 250
            val buffer = ByteArray(4096)

            while (running) {
                try {
                    val packet = DatagramPacket(buffer, buffer.size)
                    sock.receive(packet)
                    val bytes = packet.data.copyOfRange(packet.offset, packet.offset + packet.length)
                    emit(
                        event("datagram")
                            .put("data", Base64.encodeToString(bytes, Base64.NO_WRAP))
                    )
                } catch (_: SocketTimeoutException) {
                    // Nothing arrived in this window; look again.
                }
            }
        } catch (err: SocketException) {
            if (running) emit(event("error").put("message", "socket: ${err.message}"))
        } catch (err: Exception) {
            emit(event("error").put("message", err.message ?: err.toString()))
        } finally {
            running = false
            try {
                socket?.close()
            } catch (_: Exception) {
            }
            socket = null
            emit(event("closed"))
        }
    }

    /**
     * The login is one LLSD document in and one out. Only the handful of fields
     * that open a circuit are read; the rest of the reply is inventory and
     * appearance, which this viewer has no use for yet.
     */
    private fun login(host: String, port: Int, first: String, last: String, passwd: String): JSONObject {
        val request = """
            <?xml version="1.0" encoding="UTF-8"?>
            <llsd><map>
              <key>method</key><string>login</string>
              <key>first</key><string>${first}</string>
              <key>last</key><string>${last}</string>
              <key>passwd</key><string>${passwd}</string>
              <key>start</key><string>last</string>
              <key>channel</key><string>RegionViewer</string>
              <key>version</key><string>1.0</string>
              <key>agree_to_tos</key><boolean>1</boolean>
              <key>read_critical</key><boolean>1</boolean>
              <key>viewer_digest</key><string>00000000000000000000000000000000</string>
            </map></llsd>
        """.trimIndent()

        val connection = URL("http://$host:$port/").openConnection() as HttpURLConnection
        connection.requestMethod = "POST"
        connection.doOutput = true
        connection.connectTimeout = 20000
        connection.readTimeout = 60000
        connection.setRequestProperty("Content-Type", "application/llsd+xml")
        connection.setRequestProperty("Content-Length", request.toByteArray().size.toString())
        try {
            connection.outputStream.use { it.write(request.toByteArray()) }
            val reply = BufferedReader(InputStreamReader(connection.inputStream)).use { it.readText() }
            val agentId = field(reply, "agent_id")
                ?: throw IllegalStateException(field(reply, "message") ?: "login refused")
            val sessionId = field(reply, "session_id") ?: throw IllegalStateException("login reply has no session")
            val circuitCode = field(reply, "circuit_code")?.toIntOrNull()
                ?: throw IllegalStateException("login reply has no circuit code")
            return JSONObject()
                .put("agentId", agentId)
                .put("sessionId", sessionId)
                .put("circuitCode", circuitCode)
                .put("simIp", field(reply, "sim_ip") ?: host)
                .put("simPort", field(reply, "sim_port")?.toIntOrNull() ?: port)
                .put("seedCapability", field(reply, "seed_capability") ?: "")
        } finally {
            connection.disconnect()
        }
    }

    /** One value out of the login reply's flat map: `<key>name</key><type>value</type>`. */
    private fun field(xml: String, name: String): String? =
        Regex("<key>$name</key>\\s*<\\w+>([^<]*)</").find(xml)?.groupValues?.get(1)
}
