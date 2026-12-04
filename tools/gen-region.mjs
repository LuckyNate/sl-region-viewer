// Generates the prototype region and the ring of stand-ins around it.
//
// Everything is authored in Second Life coordinates: metres, Z up, x east,
// y north, and the region origin at a CORNER (not the centre). A region is
// 256 x 256 m, terrain is a 1 m heightfield of 16-bit samples.
//
// The noise is sampled in GLOBAL grid space and the whole ring is normalised
// against one set of bounds, so neighbouring regions meet on the shared edge
// with no seam and the same water level. The eight around the parent are
// stand-ins: real terrain, so the world does not end at the region border and a
// crossing has somewhere to go, but nothing else in them.

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const GRID = { x: 0, y: 0 };
export const REGION_SIZE = 256;
export const WATER_HEIGHT = 20;
export const SPAWN_HEIGHT = 22.6;

export const REGIONS_ROOT = path.join(ROOT, 'regions');

// The parent region's folder: the one the host serves, journals into and keeps
// the objects file in. Named here because the layout of `regions/` is this
// file's business and nothing else should be spelling it out.
export const REGION_DIR = path.join(REGIONS_ROOT, `${GRID.x}-${GRID.y}`);

// The parent first, then the eight that touch it. Nothing beyond one ring: the
// viewer draws these and the fog hides whatever is past them.
export const RING = [
  [0, 0],
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
];

const RING_MIN = -1;
const RING_MAX = 1;
const SAMPLES = REGION_SIZE + 1; // 257 x 257 samples, 1 m apart
const SPACING = 1;
// The whole ring sampled as one field, so the edges are the same numbers.
const BIG = (RING_MAX - RING_MIN + 1) * REGION_SIZE + 1;
const NOISE_SEED = 0x9e3779b1;

// Height band the region is normalised into. Water sits at 20, so roughly the
// lowest quarter of the ring ends up submerged.
const BAND_MIN = 12;
const BAND_MAXÈHÂ‚™[˜İ[Ûˆ\ÚŠ^^KÙYY
HÂˆ]HX]š[][
^ÍÍÍŒLÎLÊHˆX]š[][
^KLŒÊHˆX]š[][
ÙYYLÍLŒMÊNÂˆHX]š[][
ˆ
ˆLÊKLÍLŒMÍÊNÂˆHˆMÂˆ™]\›ˆ
ˆ
HÈMMÌMNÂŸB‚˜ÛÛœİÛ[ÛİH

HOˆ
ˆ
ˆ
ÈHˆ
ˆ
NÂ‚™[˜İ[Ûˆ˜[YS›Ú\ÙJKÙYY
HÂˆÛÛœİ^HX]™›ÛÜŠ
NÂˆÛÛœİ^HHX]™›ÛÜŠJNÂˆÛÛœİHÛ[Ûİ
H^
NÂˆÛÛœİHHÛ[Ûİ
HH^JNÂˆÛÛœİHH\ÚŠ^^KÙYY
NÂˆÛÛœİˆH\ÚŠ^
ÈK^KÙYY
NÂˆÛÛœİÈH\ÚŠ^^H
ÈKÙYY
NÂˆÛÛœİH\ÚŠ^
ÈK^H
ÈKÙYY
NÂˆ™]\›ˆ
H
ˆ
HH
H
Èˆ
ˆ
H
ˆ
HHJH
È
È
ˆ
HH
H
È
ˆ
H
ˆNÂŸB‚™[˜İ[Ûˆ˜›JKØİ]™\ÈH
HÂˆ]İ[HHÂˆ][\HNÂˆ]œ™\HHNÂˆ›Üˆ
]ÈHÈÈØİ]™\ÎÈÊÊÊHÂˆİ[H
ÏH[\
ˆ˜[YS›Ú\ÙJ
ˆœ™\KH
ˆœ™\K“ÒTÑWÔÑQQ
ÈÈ
ˆLÌJNÂˆœ™\H
HÂˆ[\
HNÂˆBˆ™]\›ˆİ[NÂŸB‚‹ËÈ˜]È
[››Ü›X[\ÙY
H\œ˜Z[ˆÚ\H]HÛØ˜[ÜšYÜÚ][Û‹[ˆY]™\Ë‚™[˜İ[Ûˆ˜]ÒZYÚ
ŞŞJHÂˆÛÛœİ[ÈH˜›JŞÈLLŞHÈLL
NÂˆÛÛœİ]Z[H˜›JŞÈÍ
ÈLŞHÈÍH
NÂˆ™]\›ˆ[È
ˆÎ
È]Z[
ˆŒŒÂŸB‚˜\Ş[˜È[˜İ[ÛˆÜš]RY“Z\ÜÚ[™Êš[K]JHÂˆHÂˆ]ØZ]œÜÜš]Qš[Jš[K]KÈ›YÎˆ	Ş	ÈJNÂˆHØ]Ú
\œŠHÂˆYˆ
\œ‹˜ÛÙHOOH	ÑQVTÕ	ÊH›İÈ\œÂˆBŸB‚™[˜İ[Ûˆ™YÚ[Û‘\ŠŞŞJHÂˆ™]\›ˆ]š›Ú[Š‘QÒSÓ”×Ô“ÓÕ	ÙŞKIÙŞ_X
NÂŸB‚™[˜İ[Ûˆ™YÚ[Û“Y]JŞŞKZ[‹X^
HÂˆÛÛœİ\™[HŞOOHÔ’Q	‰ˆŞHOOHÔ’QNÂˆ™]\›ˆÂˆ›Ü›X]ˆKˆ˜[YNˆ\™[È	Ô›İİ\H™YÚ[Û‰Èˆİ[™Z[ˆ	ÙŞKIÙŞ_Xˆİ[™[ˆ\\™[ˆ[™NˆÈÜšYˆŞÜšYNˆŞHKˆÚ^™Nˆ‘QÒSÓ—ÔÒV‘KˆØ]\’ZYÚˆĞUT—ÒRQÒˆÜ]Ûˆ\™[ÈÈˆ‘QÒSÓ—ÔÒV‘HÈ‹Nˆ‘QÒSÓ—ÔÒV‘HÈ‹ˆÔUÓ—ÒRQÒHˆ[ˆ[š\›Û›Y[ˆÂˆİ[^š[]]ˆŒKˆİ[‘[]˜][ÛˆÎˆÚŞUÜˆ	ÈÍÙ˜N	ËˆÚŞRÜš^›Ûˆ	ÈØÙ™LN	ËˆKˆ\œ˜Z[ˆÂˆš[Nˆ	İ\œ˜Z[‹œ˜]ÉËˆÚYˆĞSTTËˆZYÚˆĞSTTËˆØ[\TÜXÚ[™ÎˆÔPÒS‘Ëˆ[˜ÛÙ[™Îˆ	İZ[M›IËˆZ[’ZYÚˆZ[‹ˆX^ZYÚˆX^ˆKˆNÂŸB‚™^Ü\Ş[˜È[˜İ[Ûˆ[œİ\™Tš[™ÊÈ›Ü˜ÙHH˜[ÙHHHßJHÂˆÛÛœİ\™[Y]HH]š›Ú[Š™YÚ[Û‘\ŠÔ’QÔ’QJK	Ü™YÚ[Û‹šœÛÛ‰ÊNÂˆÛÛœİ^\İÈH]ØZ]œÜˆ˜XØÙ\ÜÊ\™[Y]JBˆ[Š

HOˆYJBˆ˜Ø]Ú


HOˆ˜[ÙJNÂˆYˆ
^\İÈ	‰ˆY›Ü˜ÙJH™]\›ˆ‘QÒSÓ”×Ô“ÓÕÂ‚ˆËÈKˆØ[\HHÚÛHš[™ÈÛ˜ÙK[ˆÛØ˜[ÜšYÜXÙK‚ˆÛÛœİšY[H™]È›Ø]\œ˜^J’QÈ
ˆ’QÊNÂˆ]˜]ÓZ[ˆH[™š[š]NÂˆ]˜]ÓX^HR[™š[š]NÂˆ›Üˆ
]ˆHÈˆ’QÎÈŠÊÊHÂˆ›Üˆ
]HHÈH’QÎÈJÊÊHÂˆÛÛœİŞH’S‘×ÓRSˆ
ˆ‘QÒSÓ—ÔÒV‘H
ÈH
ˆÔPÒS‘ÎÂˆÛÛœİŞHH’S‘×ÓRSˆ
ˆ‘QÒSÓ—ÔÒV‘H
Èˆ
ˆÔPÒS‘ÎÂˆÛÛœİˆH˜]ÒZYÚ
ŞŞJNÂˆšY[Úˆ
ˆ’QÈ
ÈWHHÂˆYˆ
ˆ˜]ÓZ[ŠH˜]ÓZ[ˆHÂˆYˆ
ˆˆ˜]ÓX^
H˜]ÓX^HÂˆBˆB‚ˆËÈ‹ˆ›Ü›X[\ÙH[ÈHZYÚ˜[™ˆH\™[ÙY\ÈH›]Ü]ÛˆÚ[ˆ[‚ˆËÈ]ÈZYNÈHİ[™Z[œÈ\™HY\È^HÛÛYHİ]ÙˆH›Ú\ÙK‚ˆÛÛœİÜ[ˆHX]›X^
YKM‹˜]ÓX^H˜]ÓZ[ŠNÂˆÛÛœİ\™[œ›ÛHH
Ô’QH’S‘×ÓRSŠH
ˆ‘QÒSÓ—ÔÒV‘NÂˆÛÛœİ\™[ÈH\™[œ›ÛH
È‘QÒSÓ—ÔÒV‘NÂˆÛÛœİ\™[Ù[™HH\™[œ›ÛH
È‘QÒSÓ—ÔÒV‘HÈÂˆÛÛœİZYÚÓHH™]È›Ø]\œ˜^JšY[›[™İ
NÂˆ]Z[ˆH[™š[š]NÂˆ]X^HR[™š[š]NÂˆ›Üˆ
]ˆHÈˆ’QÎÈŠÊÊHÂˆ›Üˆ
]HHÈH’QÎÈJÊÊHÂˆÛÛœİÈHˆ
ˆ’QÈ
ÈNÂˆ]HS‘ÓRSˆ
È

šY[Ú×HH˜]ÓZ[ŠHÈÜ[ŠH
ˆ
S‘ÓPVHS‘ÓRSŠNÂˆÛÛœİ[œÚYT\™[HHH\™[œ›ÛH	‰ˆHH\™[È	‰ˆˆH\™[œ›ÛH	‰ˆˆH\™[ÎÂˆYˆ
[œÚYT\™[
HÂˆÛÛœİHX]š\İ
HH\™[Ù[™KˆH\™[Ù[™JNÂˆÛÛœİÚ[ˆHHHÛ[Ûİ
X]›Z[ŠKÈŠJNÂˆH
ˆ
HHÚ[ŠH
ÈÔUÓ—ÒRQÒ
ˆÚ[ÂˆBˆZYÚÓVÚ×HHÂˆYˆ
Z[ŠHZ[ˆHÂˆYˆ
ˆX^
HX^HÂˆBˆB‚ˆËÈËˆÛ™HÙ]Ùˆ[˜ÛÙH›İ[™È›ÜˆHš[™ËÛÈHÚ\™YYÙ\ÈYÜ™YK‚ˆZ[ˆHX]™›ÛÜŠZ[ˆ
ˆL
HÈLÂˆX^HX]˜ÙZ[
X^
ˆL
HÈLÂˆÛÛœİİ]Ü[ˆHX]›X^
ŒKX^HZ[ŠNÂ‚ˆ›Üˆ
ÛÛœİÙŞŞWHÙˆ’S‘ÊHÂˆÛÛœİ\ˆH™YÚ[Û‘\ŠŞŞJNÂˆ]ØZ]œÜ›ZÙ\Š\‹È™Xİ\œÚ]™NˆYHJNÂ‚ˆËÈH™YÚ[Û‰ÜÈİÛˆÛÜ›™\ˆÙˆHš[™ËÛÜ›™\ˆÈÛÜ›™\ˆ[˜Û\Ú]™KÛÈBˆËÈ\İÛÛ[[ˆÙˆÛ™H\ÈHš\œİÛÛ[[ˆÙˆH™^‚ˆÛÛœİœ›ÛVH
ŞH’S‘×ÓRSŠH
ˆ‘QÒSÓ—ÔÒV‘NÂˆÛÛœİœ›ÛVHH
ŞHH’S‘×ÓRSŠH
ˆ‘QÒSÓ—ÔÒV‘NÂˆÛÛœİ˜]ÈH™]ÈZ[M\œ˜^JĞSTTÈ
ˆĞSTTÊNÂˆ›Üˆ
]ˆHÈˆĞSTTÎÈŠÊÊHÂˆ›Üˆ
]HHÈHĞSTTÎÈJÊÊHÂˆÛÛœİHZYÚÓVÊœ›ÛVH
ÈŠH
ˆ’QÈ
È
œ›ÛV
ÈJWNÂˆÛÛœİˆHX]œ›İ[™


HZ[ŠHÈİ]Ü[ŠH
ˆMLÍJNÂˆ˜]ÖÚˆ
ˆĞSTTÈ
ÈWHHX]›X^
X]›Z[ŠMLÍKŠJNÂˆBˆBˆ]ØZ]œÜÜš]Qš[J]š›Ú[Š\‹	İ\œ˜Z[‹œ˜]ÉÊKY™™\‹™œ›ÛJ˜]Ë˜Y™™\‹˜]Ë˜]SÙ™œÙ]˜]Ë˜]S[™İ
JNÂ‚ˆÛÛœİY]HH™YÚ[Û“Y]JŞŞKZ[‹X^
NÂˆ]ØZ]œÜÜš]Qš[J]š›Ú[Š\‹	Ü™YÚ[Û‹šœÛÛ‰ÊK”ÓÓ‹œİš[™ÚYJY]K[ŠH
È	×‰ÊNÂ‚ˆËÈ]™\H™YÚ[ÛˆÙY\È]ÈİÛˆÛÛ[ÎˆHš[H™[Û™ÜÈÈH™YÚ[Ûˆ]ˆËÈİ[™È[‹ÛÈÚ]\ÈZ[[ˆH™ZYÚ›İ\ˆ\ÈÜš][ˆ™^ÛÜˆ[œİXYÙ‚ˆËÈ[ÈH\™[	ÜÈš[K‚ˆ]ØZ]Üš]RY“Z\ÜÚ[™Êˆ]š›Ú[Š\‹	ÛØš™XİË›Ù[	ÊKˆ	ÏŞ[™\œÚ[ÛHŒKŒˆ[˜ÛÙ[™ÏH•U‹NÏ—KKHšY]Ù\ˆZ[˜XÚİ\ÈÛÈ\™KÛ™HÙˆØİ[Y[\ˆ[šÜÙ]ˆKO—ÙX\ÏÛÙ—‰Âˆ
NÂ‚ˆYˆ
ŞOOHÔ’Q	‰ˆŞHOOHÔ’QJHÂˆ›Üˆ
ÛÛœİİXˆÙˆÉÚ›İ\›˜[	Ë	ØØXÚIË	İ^\™\ÉË	ÛY\Ú\É×JHÂˆ]ØZ]œÜ›ZÙ\Š]š›Ú[Š\‹İXŠKÈ™Xİ\œÚ]™NˆYHJNÂˆBˆ]ØZ]Üš]RY“Z\ÜÚ[™Êˆ]š›Ú[Š\‹	ÛX[šY™\İšœÛÛ‰ÊKˆ”ÓÓ‹œİš[™ÚYJÈ›Ü›X]ˆK^\™\Îˆ×KY\Ú\Îˆ×K›İNˆ	ÛZ\ÜÚ[™È\ÜÙ]È™\ÛÛ™HÈ™]]˜[Ü™^IÈK[ŠH
È	×‰Âˆ
NÂˆ]ØZ]Üš]RY“Z\ÜÚ[™Êˆ]š›Ú[Š\‹	ÜØÙ[™KšœÛÛ‰ÊKˆ”ÓÓ‹œİš[™ÚYJÈ›Ü›X]ˆK›İNˆ	Û›Ü›X[\ÙY[[YH›Ü›KÙ[™\˜]Yœ›ÛHØš™XİË›Ù[	ËØš™XİÎˆ×HK[ŠH
È	×‰Âˆ
NÂˆBˆB‚ˆ™]\›ˆ‘QÒSÓ”×Ô“ÓÕÂŸB‚‹ËÈHÜİÙ\™\ÈÛ™H™YÚ[Û‹›İHš[™ËÛÈ]\ÚÜÈ›ÜˆH\™[H˜[YK‚‹ËÈØ[YHÛÜšÎˆYˆHš[™È\È\™HH\™[\Ë[™Yˆ]\È›İÙ[™\˜][™È]‹ËÈœš[™ÜÈHİ[™Z[œÈ[ˆÚ]]‚™^ÜÛÛœİ[œİ\™T™YÚ[ÛˆH[œİ\™Tš[™ÎÂ‚šYˆ
›ØÙ\ÜË˜\™İ–ÌWH	‰ˆ]œ™\ÛÛ™J›ØÙ\ÜË˜\™İ–ÌWJHOOHš[UT“Ô]
[\Ü›Y]K\›
JHÂˆ[œİ\™Tš[™ÊÈ›Ü˜ÙNˆ›ØÙ\ÜË˜\™İ‹š[˜ÛY\Ê	ËKY›Ü˜ÙIÊHJK[Š
\ŠHOˆÂˆÛÛœÛÛK›ÙÊ	Ü™YÚ[ÛœÈ™XYN‰Ë\ŠNÂˆJNÂŸB