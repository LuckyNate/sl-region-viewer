// ---------------------------------------------------------------------------
// LSL, known client-side.
//
// The language service answers questions about source text without a simulator:
// what a word is, what could follow what has been typed, where the next line
// should start. Nothing here runs a script — there is no interpreter in this
// viewer — and the tables double as the vocabulary the compiler stand-in checks
// names against, so a function offered in completion is a function the checker
// knows.
//
// Pure data and pure functions: no DOM, no three.js, no imports. That is what
// lets tools/lsl-check.mjs (the host's stand-in compiler) use the same tables as
// the browser, instead of two drifting copies of the language.
// ---------------------------------------------------------------------------

export const KEYWORDS = [
  'integer', 'float', 'string', 'key', 'vector', 'rotation', 'list',
  'if', 'else', 'while', 'for', 'do', 'jump', 'return', 'state', 'default',
];

export const EVENTS = [
  'at_rot_target', 'at_target', 'attach', 'changed', 'collision', 'collision_end',
  'collision_start', 'control', 'dataserver', 'email', 'experience_permissions',
  'experience_permissions_denied', 'game_control', 'game_score', 'http_request',
  'http_response', 'land_collision', 'land_collision_end', 'land_collision_start',
  'link_message', 'listen', 'money', 'moving_end', 'moving_start', 'no_sensor',
  'not_at_rot_target', 'not_at_target', 'object_rez', 'on_rez', 'path_update',
  'remote_data', 'run_time_permissions', 'sensor', 'state_entry', 'state_exit',
  'timer', 'touch', 'touch_end', 'touch_start', 'transaction_result',
  'xml_rpc_reply',
];

export const CONSTANTS = [
  'TRUE', 'FALSE', 'NULL_KEY', 'ZERO_VECTOR', 'ZERO_ROTATION',
  'PI', 'TWO_PI', 'PI_BY_TWO', 'DEG_TO_RAD', 'RAD_TO_DEG', 'SQRT2',
  'EOF', 'PUBLIC_CHANNEL', 'DEBUG_CHANNEL', 'JSON_INVALID',
  'PERMISSION_DEBIT', 'PERMISSION_TAKE_CONTROLS', 'PERMISSION_TRIGGER_ANIMATION',
  'PERMISSION_ATTACH', 'PERMISSION_CHANGE_LINKS', 'PERMISSION_TRACK_CAMERA',
  'PERMISSION_CONTROL_CAMERA', 'PERMISSION_TELEPORT', 'PERMISSION_SILENT_ESTATE_MANAGEMENT',
  'PERMISSION_OVERRIDE_ANIMATIONS', 'PERMISSION_RETURN_OBJECTS',
  'AGENT', 'ACTIVE', 'PASSIVE', 'SCRIPTED', 'CONTROL_FWD', 'CONTROL_BACK',
  'CONTROL_LEFT', 'CONTROL_RIGHT', 'CONTROL_UP', 'CONTROL_DOWN',
  'STATUS_PHYSICS', 'STATUS_ROTATE_X', 'STATUS_ROTATE_Y', 'STATUS_ROTATE_Z',
  'CHANGED_OWNER', 'CHANGED_LINK', 'CHANGED_SCALE', 'CHANGED_COLOR',
  'CHANGED_INVENTORY', 'CHANGED_POSITION', 'CHANGED_SHAPE',
];

// The functions worth documenting to a thumb: signature in the comment block,
// and the summary shown when the name is tapped in the completion list.
export const FUNCTION_DOCS = {
  llSay: { returns: '', params: 'integer channel, string msg', summary: 'Says msg on channel; 0 is public chat.' },
  llWhisper: { returns: '', params: 'integer channel, string msg', summary: 'Says msg on channel, heard within 10 m.' },
  llShout: { returns: '', params: 'integer channel, string msg', summary: 'Says msg on channel, heard within 100 m.' },
  llOwnerSay: { returns: '', params: 'string msg', summary: 'Says msg to the object owner alone.' },
  llRegionSayTo: { returns: '', params: 'key target, integer channel, string msg', summary: 'Says msg to one avatar or object anywhere in the region.' },
  llGetPos: { returns: 'vector', params: '', summary: "Returns the object's position in region coordinates." },
  llGetLocalPos: { returns: 'vector', params: '', summary: 'Returns the position relative to the root prim.' },
  llSetPos: { returns: '', params: 'vector pos', summary: 'Moves the object to pos, within 10 m per call for the root.' },
  llSetRot: { returns: '', params: 'rotation rot', summary: 'Sets the object rotation.' },
  llSetScale: { returns: '', params: 'vector scale', summary: 'Sets the object size.' },
  llGetScale: { returns: 'vector', params: '', summary: 'Returns the object size.' },
  llSetText: { returns: '', params: 'string text, vector color, float alpha', summary: 'Floats text above the object; empty text clears it.' },
  llGetOwner: { returns: 'key', params: '', summary: 'Returns the key of the object owner.' },
  llGetKey: { returns: 'key', params: '', summary: 'Returns the key of the scripted object.' },
  llGetObjectName: { returns: 'string', params: '', summary: 'Returns the object name.' },
  llSetObjectName: { returns: '', params: 'string name', summary: 'Renames the object.' },
  llGetTime: { returns: 'float', params: '', summary: 'Seconds since the script was last reset or llResetTime was called.' },
  llResetTime: { returns: '', params: '', summary: 'Restarts the llGetTime clock.' },
  llSetTimerEvent: { returns: '', params: 'float sec', summary: 'Starts the timer event every sec seconds; 0 stops it.' },
  llGetUnixTime: { returns: 'integer', params: '', summary: 'Seconds since 1970.' },
  llGetTimestamp: { returns: 'string', params: '', summary: 'ISO 8601 timestamp string.' },
  llSleep: { returns: '', params: 'float sec', summary: 'Suspends the script; blocks the whole simulator for that object.' },
  llSensor: { returns: '', params: 'string name, key id, integer type, float range, float arc', summary: 'Scans for nearby agents, objects or both.' },
  llSensorRepeat: { returns: '', params: 'string name, key id, integer type, float range, float arc, float rate', summary: 'Repeats llSensor every rate seconds.' },
  llSensorRemove: { returns: '', params: '', summary: 'Stops a repeating sensor.' },
  llListen: { returns: 'integer', params: 'integer channel, string name, key id, string msg', summary: 'Starts listening; returns a handle for llListenRemove.' },
  llListenControl: { returns: '', params: 'integer handle, integer active', summary: 'Enables or disables a listener.' },
  llListenRemove: { returns: '', params: 'integer handle', summary: 'Closes a listener.' },
  llDialog: { returns: '', params: 'key avatar, string message, list buttons, integer channel', summary: 'Shows a dialog with up to 12 buttons; the reply arrives on channel.' },
  llTextBox: { returns: '', params: 'key avatar, string message, integer channel', summary: 'Asks the avatar for a line of text; the reply arrives on channel.' },
  llRequestPermissions: { returns: '', params: 'key avatar, integer permissions', summary: 'Asks the avatar for permissions; answered in run_time_permissions.' },
  llGetPermissions: { returns: 'integer', params: '', summary: 'Permission flags granted to this script.' },
  llGetPermissionsKey: { returns: 'key', params: '', summary: 'The avatar the permissions were granted by.' },
  llTakeControls: { returns: '', params: 'integer controls, integer accept, integer pass_on', summary: 'Captures avatar movement controls.' },
  llReleaseControls: { returns: '', params: '', summary: 'Gives captured controls back.' },
  llTriggerSound: { returns: '', params: 'string sound, float volume', summary: 'Plays a sound attached to the object.' },
  llPlaySound: { returns: '', params: 'string sound, float volume', summary: 'Plays a sound at the object.' },
  llLoopSound: { returns: '', params: 'string sound, float volume', summary: 'Plays a sound on a loop.' },
  llStopSound: { returns: '', params: '', summary: 'Stops sounds started by this script.' },
  llParticleSystem: { returns: '', params: 'list rules', summary: 'Starts, changes or clears the particle system.' },
  llSetAlpha: { returns: '', params: 'float alpha, integer face', summary: 'Sets face transparency.' },
  llSetColor: { returns: '', params: 'vector color, integer face', summary: 'Sets face colour.' },
  llGetColor: { returns: 'vector', params: 'integer face', summary: 'Returns the colour of a face.' },
  llGetAlpha: { returns: 'float', params: 'integer face', summary: 'Returns the transparency of a face.' },
  llSetPrimitiveParams: { returns: '', params: 'list rules', summary: 'Sets one or more prim parameters.' },
  llGetPrimitiveParams: { returns: 'list', params: 'list rules', summary: 'Reads prim parameters.' },
  llSetLinkPrimitiveParamsFast: { returns: '', params: 'integer link, list rules', summary: 'Sets parameters on any prim in the linkset without a delay.' },
  llGetNumberOfPrims: { returns: 'integer', params: '', summary: 'Prims in the linkset, plus seated avatars.' },
  llGetLinkNumber: { returns: 'integer', params: '', summary: 'Link number of this prim; 0 when not linked.' },
  llMessageLinked: { returns: '', params: 'integer link, integer num, string str, key id', summary: 'Sends a link_message to the linkset.' },
  llRezObject: { returns: '', params: 'string inventory, vector pos, vector vel, rotation rot, integer param', summary: 'Rezzes an object from this prim inventory.' },
  llRezAtRoot: { returns: '', params: 'string inventory, vector pos, vector vel, rotation rot, integer param', summary: 'Rezzes with the root prim at pos.' },
  llGiveInventory: { returns: '', params: 'key destination, string inventory', summary: 'Offers an inventory item to an avatar or object.' },
  llGiveInventoryList: { returns: '', params: 'key destination, string folder, list inventory', summary: 'Offers several items as one folder.' },
  llAllowInventoryDrop: { returns: '', params: 'integer allow', summary: 'Accepts or refuses items dropped on the object.' },
  llGetInventoryNumber: { returns: 'integer', params: 'integer type', summary: 'How many items of a type the prim inventory holds.' },
  llGetInventoryName: { returns: 'string', params: 'integer type, integer number', summary: 'Name of the numbered inventory item.' },
  llGetInventoryKey: { returns: 'key', params: 'string name', summary: 'Asset key of an inventory item.' },
  llRemoveInventory: { returns: '', params: 'string item', summary: 'Deletes an inventory item.' },
  llStringLength: { returns: 'integer', params: 'string src', summary: 'Characters in src.' },
  llSubStringIndex: { returns: 'integer', params: 'string src, string pattern', summary: 'Position of pattern in src, or -1.' },
  llGetSubString: { returns: 'string', params: 'string src, integer start, integer end', summary: 'Slice of src, inclusive.' },
  llInsertString: { returns: 'string', params: 'string dst, integer position, string src', summary: 'dst with src inserted at position.' },
  llDeleteSubString: { returns: 'string', params: 'string src, integer start, integer end', summary: 'src without the range.' },
  llToUpper: { returns: 'string', params: 'string src', summary: 'Upper case copy.' },
  llToLower: { returns: 'string', params: 'string src', summary: 'Lower case copy.' },
  llStringTrim: { returns: 'string', params: 'string src, integer type', summary: 'src without leading or trailing space.' },
  llParseString2List: { returns: 'list', params: 'string src, list separators, list spacers', summary: 'Splits src into a list.' },
  llList2String: { returns: 'string', params: 'list src, integer index', summary: 'Item at index as a string.' },
  llList2Integer: { returns: 'integer', params: 'list src, integer index', summary: 'Item at index as an integer.' },
  llList2Float: { returns: 'float', params: 'list src, integer index', summary: 'Item at index as a float.' },
  llList2Vector: { returns: 'vector', params: 'list src, integer index', summary: 'Item at index as a vector.' },
  llList2Key: { returns: 'key', params: 'list src, integer index', summary: 'Item at index as a key.' },
  llGetListLength: { returns: 'integer', params: 'list src', summary: 'Items in the list.' },
  llGetListEntryType: { returns: 'integer', params: 'list src, integer index', summary: 'Type constant of an item.' },
  llListFindList: { returns: 'integer', params: 'list src, list test', summary: 'Index of test inside src, or -1.' },
  llListSort: { returns: 'list', params: 'list src, integer stride, integer ascending', summary: 'Sorted copy of src.' },
  llDumpList2String: { returns: 'string', params: 'list src, string separator', summary: 'Joins a list into a string.' },
  llFrand: { returns: 'float', params: 'float mag', summary: 'Random number in [0, mag).' },
  llRound: { returns: 'integer', params: 'float val', summary: 'Nearest integer.' },
  llFloor: { returns: 'integer', params: 'float val', summary: 'Largest integer not above val.' },
  llCeil: { returns: 'integer', params: 'float val', summary: 'Smallest integer not below val.' },
  llFabs: { returns: 'float', params: 'float val', summary: 'Absolute value.' },
  llSqrt: { returns: 'float', params: 'float val', summary: 'Square root.' },
  llPow: { returns: 'float', params: 'float base, float exp', summary: 'base raised to exp.' },
  llVecMag: { returns: 'float', params: 'vector vec', summary: 'Length of vec.' },
  llVecNorm: { returns: 'vector', params: 'vector vec', summary: 'vec scaled to unit length.' },
  llVecDist: { returns: 'float', params: 'vector a, vector b', summary: 'Distance between two points.' },
  llRot2Euler: { returns: 'vector', params: 'rotation rot', summary: 'Radians on each axis.' },
  llEuler2Rot: { returns: 'rotation', params: 'vector vec', summary: 'Rotation from radians.' },
  llRotBetween: { returns: 'rotation', params: 'vector a, vector b', summary: 'Rotation that turns a to face b.' },
  llRot2Fwd: { returns: 'vector', params: 'rotation rot', summary: 'Forward axis of rot.' },
  llRot2Up: { returns: 'vector', params: 'rotation rot', summary: 'Up axis of rot.' },
  llSameGroup: { returns: 'integer', params: 'key id', summary: 'Whether id is in the same group as the object.' },
  llDetectedKey: { returns: 'key', params: 'integer number', summary: 'Key of a detected item in a sensor or collision event.' },
  llDetectedName: { returns: 'string', params: 'integer number', summary: 'Name of a detected item.' },
  llDetectedPos: { returns: 'vector', params: 'integer number', summary: 'Position of a detected item.' },
  llDetectedOwner: { returns: 'key', params: 'integer number', summary: 'Owner of a detected item.' },
  llDetectedType: { returns: 'integer', params: 'integer number', summary: 'Type flags of a detected item.' },
  llInstantMessage: { returns: '', params: 'key user, string message', summary: 'Sends an IM to an avatar.' },
  llEmail: { returns: '', params: 'string address, string subject, string message', summary: 'Sends an email from the object.' },
  llHTTPRequest: { returns: 'key', params: 'string url, list parameters, string body', summary: 'Starts an HTTP request; the answer arrives in http_response.' },
  llLoadURL: { returns: '', params: 'key avatar, string message, string url', summary: 'Asks the avatar whether to open a web page.' },
  llRequestAgentData: { returns: 'key', params: 'key id, integer data', summary: 'Asks the simulator for avatar data; answered in dataserver.' },
  llRequestInventoryData: { returns: 'key', params: 'string name', summary: 'Asks for the location stored with an inventory item.' },
  llGetObjectDetails: { returns: 'list', params: 'key id, list params', summary: 'Reads parameters of another object.' },
  llGetAgentSize: { returns: 'vector', params: 'key id', summary: 'Bounding box size of an avatar.' },
  llGetAgentInfo: { returns: 'integer', params: 'key id', summary: 'Activity flags for an avatar.' },
  llKey2Name: { returns: 'string', params: 'key id', summary: 'Name of a key, if it is in the region.' },
  llGetDisplayName: { returns: 'string', params: 'key id', summary: 'Display name of a key.' },
  llGetUsername: { returns: 'string', params: 'key id', summary: 'Legacy username of a key.' },
  llSetStatus: { returns: '', params: 'integer status, integer value', summary: 'Sets physics and rotation status flags.' },
  llSetVehicleType: { returns: '', params: 'integer type', summary: 'Chooses the vehicle behaviour model.' },
  llMoveToTarget: { returns: '', params: 'vector target, float tau', summary: 'Moves a physics object towards target.' },
  llStopMoveToTarget: { returns: '', params: '', summary: 'Stops llMoveToTarget.' },
  llApplyImpulse: { returns: '', params: 'vector momentum, integer local', summary: 'Pushes a physics object once.' },
  llSetForce: { returns: '', params: 'vector force, integer local', summary: 'Applies a continuous force.' },
  llGetMass: { returns: 'float', params: '', summary: 'Mass of the object.' },
  llGetObjectMass: { returns: 'float', params: 'key id', summary: 'Mass of another object.' },
  llGetFreeMemory: { returns: 'integer', params: '', summary: 'Bytes of script memory still free.' },
  llGetUsedMemory: { returns: 'integer', params: '', summary: 'Bytes of script memory in use.' },
  llSetMemoryLimit: { returns: 'integer', params: 'integer limit', summary: 'Asks for a memory budget.' },
  llResetScript: { returns: '', params: '', summary: 'Resets this script and runs state_entry again.' },
  llResetOtherScript: { returns: '', params: 'string name', summary: 'Resets another script in the same prim.' },
  llGetScriptState: { returns: 'integer', params: 'string name', summary: 'Whether another script is running.' },
  llSetScriptState: { returns: '', params: 'string name, integer running', summary: 'Starts or stops another script in the prim.' },
  llMinEventDelay: { returns: '', params: 'float delay', summary: 'Minimum gap between events for this script.' },
};

// Names the parser should accept as built-in calls even where there is no
// documentation entry. The list is deliberately short: a name that is missing
// shows up as a compiler error rather than passing silently, and adding one is a
// one-line change.
const EXTRA_FUNCTIONS = [
  'llAbs', 'llAngleBetween', 'llAcos', 'llAsin', 'llAtan2', 'llAxes2Rot',
  'llBase64ToString', 'llCastRay', 'llChar', 'llCSV2List', 'llCloud',
  'llCollisionFilter', 'llCollisionSound', 'llCollisionSprite', 'llCos',
  'llCreateLink', 'llDeleteSubList', 'llDetachFromAvatar', 'llDie',
  'llEscapeURL', 'llGetAttached', 'llGetBoundingBox', 'llGetCameraPos',
  'llGetCameraRot', 'llGetCenterOfMass', 'llGetEnergy', 'llGetEnv',
  'llGetGeometricCenter', 'llGetInventoryCreator', 'llGetInventoryPermMask',
  'llGetInventoryType', 'llGetLinkKey', 'llGetLinkName', 'llGetLinkPrimitiveParams',
  'llGetNotecardLine', 'llGetObjectPrimCount', 'llGetOmega', 'llGetParcelFlags',
  'llGetParcelMaxPrims', 'llGetParcelPrimCount', 'llGetRegionName',
  'llGetRegionCorner', 'llGetRegionFPS', 'llGetRootPosition', 'llGetRootRotation',
  'llGetSimulatorHostname', 'llGetStartParameter', 'llGetTexture', 'llGetVel',
  'llGiveMoney', 'llGround', 'llGroundNormal', 'llGroundSlope', 'llHTTPResponse',
  'llIntegerToBase64', 'llJson2List', 'llJsonGetValue',
  'llJsonSetValue', 'llLinksetDataDelete', 'llLinksetDataRead',
  'llLinksetDataWrite', 'llList2List', 'llList2ListStrided', 'llList2Rot',
  'llListRandomize', 'llListReplaceList', 'llListStatistics', 'llLog', 'llLog10',
  'llManageEstateAccess', 'llMD5String', 'llModPow', 'llOrd', 'llOverMyLand',
  'llParseStringKeepNulls', 'llPassCollisions', 'llPassTouches',
  'llRot2Left', 'llRotLookAt', 'llRotTarget', 'llRotTargetRemove', 'llSHA1String',
  'llSetAngularVelocity', 'llSetBuoyancy', 'llSetCameraAtOffset',
  'llSetCameraEyeOffset', 'llSetCameraParams', 'llSetClickAction',
  'llSetDamage', 'llSetHoverHeight', 'llSetLinkAlpha', 'llSetLinkColor',
  'llSetLinkMedia', 'llSetLinkPrimitiveParams', 'llSetLinkTexture',
  'llSetLocalRot', 'llSetObjectDesc', 'llSetPayPrice', 'llSetPhysicsMaterial',
  'llSetPrimMediaParams', 'llSetRegionPos', 'llSetTexture', 'llSetVelocity',
  'llSin', 'llStringToBase64', 'llTan',
  'llTarget', 'llTargetOmega', 'llTargetRemove', 'llUnescapeURL', 'llUnSit',
  'llVolumeDetect', 'llGetStaticPath',
  'llSetKeyframedMotion', 'llStopHover', 'llGetClosestNavPoint',
];

export const FUNCTION_NAMES = [...new Set([...Object.keys(FUNCTION_DOCS), ...EXTRA_FUNCTIONS])].sort();

const FUNCTION_SET = new Set(FUNCTION_NAMES);
const CONSTANT_SET = new Set(CONSTANTS);
const EVENT_SET = new Set(EVENTS);
const KEYWORD_SET = new Set(KEYWORDS);

const WORD = /^[A-Za-z_][A-Za-z0-9_]*$/;

export function isFunction(name) {
  return FUNCTION_SET.has(name);
}

// --- reading source -------------------------------------------------------

const TWO_CHAR_OPS = ['==', '!=', '<=', '>=', '&&', '||', '++', '--', '+=', '-=', '*=', '/=', '%=', '<<', '>>'];

// The source as tokens, whitespace included, so a highlighter can rebuild the
// exact text and a checker can skip strings and comments without re-parsing.
export function tokenize(source) {
  const tokens = [];
  const n = source.length;
  let i = 0;
  let line = 1;
  let column = 1;

  function take(text) {
    for (let k = 0; k < text.length; k++) {
      if (text[k] === '\n') {
        line++;
        column = 1;
      } else column++;
    }
  }

  function push(type, start, end) {
    const text = source.slice(start, end);
    tokens.push({ type, text, start, end, line, column });
    take(text);
  }

  while (i < n) {
    const c = source[i];
    const start = i;

    if (c === ' ' || c === '\t' || c === '\r' || c === '\n') {
      i++;
      while (i < n && /[ \t\r\n]/.test(source[i])) i++;
      push('space', start, i);
      continue;
    }

    if (c === '/' && source[i + 1] === '/') {
      i += 2;
      while (i < n && source[i] !== '\n') i++;
      push('comment', start, i);
      continue;
    }

    if (c === '/' && source[i + 1] === '*') {
      i += 2;
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i++;
      i = Math.min(n, i + 2);
      push('comment', start, i);
      continue;
    }

    if (c === '"') {
      i++;
      while (i < n && source[i] !== '"' && source[i] !== '\n') {
        if (source[i] === '\\') i++;
        i++;
      }
      if (source[i] === '"') i++;
      push('string', start, i);
      continue;
    }

    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(source[i + 1] || ''))) {
      i++;
      while (i < n) {
        const ch = source[i];
        if (/[0-9A-Fa-fxX]/.test(ch)) i++;
        else if (ch === '.' && !source.slice(start, i).includes('.')) i++;
        else if ((ch === 'e' || ch === 'E') && /[0-9.]/.test(source[i - 1]) && !/[eE]/.test(source.slice(start, i))) i++;
        else if ((ch === '+' || ch === '-') && /[eE]$/.test(source.slice(start, i))) i++;
        else break;
      }
      push('number', start, i);
      continue;
    }

    if (/[A-Za-z_]/.test(c)) {
      i++;
      while (i < n && /[A-Za-z0-9_]/.test(source[i])) i++;
      const word = source.slice(start, i);
      let type = 'ident';
      if (KEYWORD_SET.has(word)) type = 'keyword';
      else if (EVENT_SET.has(word)) type = 'event';
      else if (CONSTANT_SET.has(word)) type = 'const';
      else if (/^ll[A-Z]/.test(word)) type = 'fn';
      push(type, start, i);
      continue;
    }

    const two = source.slice(i, i + 2);
    if (TWO_CHAR_OPS.includes(two)) {
      i += 2;
      push('op', start, i);
      continue;
    }
    if ('=+-*/%<>!&|^~'.includes(c)) {
      i++;
      push('op', start, i);
      continue;
    }
    i++;
    push('punct', start, i);
  }

  return tokens;
}

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;' };
const escapeHTML = (text) => text.replace(/[&<>]/g, (ch) => ESCAPES[ch]);

// Source as HTML, one span per token worth colouring. The editor's textarea sits
// on top of this with invisible text, which is what keeps a real Android IME
// working while the colours come from here.
export function highlight(source) {
  let html = '';
  for (const token of tokenize(source)) {
    if (token.type === 'space' || token.type === 'ident') html += escapeHTML(token.text);
    else html += `<span class="t-${token.type}">${escapeHTML(token.text)}</span>`;
  }
  // A trailing newline keeps the last line the same height as the others.
  return html + '\n';
}

// --- answering questions about a caret -----------------------------------

function userIdentifiers(source) {
  const names = new Set();
  const declared = /\b(?:integer|float|string|key|vector|rotation|list)\s+([A-Za-z_][A-Za-z0-9_]*)/g;
  const defined = /\b(?:integer|float|string|key|vector|rotation|list|void)\s+([A-Za-z_][A-Za-z0-9_]*)\s*\(/g;
  for (const re of [declared, defined]) {
    let m;
    while ((m = re.exec(source))) names.add(m[1]);
  }
  return [...names];
}

export function wordAt(source, position) {
  let start = position;
  while (start > 0 && /[A-Za-z0-9_]/.test(source[start - 1])) start--;
  let end = position;
  while (end < source.length && /[A-Za-z0-9_]/.test(source[end])) end++;
  return { word: source.slice(start, end), start, end };
}

// What could finish the word being typed. Built-ins first, because a thumb
// typing `ll` means the language, not a variable called `llama`.
export function getCompletions(source, position) {
  const { word } = wordAt(source, position);
  if (word.length < 2) return [];
  const pool = new Set([...FUNCTION_NAMES, ...CONSTANTS, ...EVENTS, ...KEYWORDS, ...userIdentifiers(source)]);
  const prefix = word.toLowerCase();
  return [...pool]
    .filter((name) => name !== word && name.toLowerCase().startsWith(prefix))
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
    .slice(0, 8);
}

export function describe(name) {
  const doc = FUNCTION_DOCS[name];
  if (!doc) return null;
  const signature = `${doc.returns ? doc.returns + ' ' : ''}${name}(${doc.params})`;
  return { name, signature, summary: doc.summary };
}

export function getFunctionSignature(name) {
  return describe(name)?.signature || null;
}

export function getDocumentation(name) {
  return describe(name)?.summary || null;
}

// Spaces the next line should start with, given where the caret is.
export function getIndentation(source, position) {
  let lineStart = position;
  while (lineStart > 0 && source[lineStart - 1] !== '\n') lineStart--;
  const before = source.slice(lineStart, position);
  const indent = /^[ \t]*/.exec(before)[0];
  const open = /\{\s*$/.test(before.trimEnd());
  return open ? indent + '    ' : indent;
}

// The bracket that closes the one just before the caret, or null. Used to keep a
// `}` on the line it belongs to rather than one indent too deep.
export function getMatchingBracket(source, position) {
  const tokens = tokenize(source).filter((t) => t.type === 'punct' && '{}()[]'.includes(t.text));
  const pairs = { '}': '{', ')': '(', ']': '[' };
  let index = tokens.length - 1;
  while (index >= 0 && tokens[index].start >= position) index--;
  if (index < 0) return null;
  const opener = tokens[index];
  const close = { '{': '}', '(': ')', '[': ']' }[opener.text];
  if (!close) return null;
  let depth = 0;
  for (let k = index; k < tokens.length; k++) {
    if (tokens[k].text === opener.text) depth++;
    else if (tokens[k].text === close) {
      depth--;
      if (depth === 0) return tokens[k];
    } else if (pairs[tokens[k].text] && pairs[tokens[k].text] !== opener.text) {
      // A different pair opened inside: the source is already unbalanced there.
    }
  }
  return null;
}

export function isWord(text) {
  return WORD.test(text);
}
