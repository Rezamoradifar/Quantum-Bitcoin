"""Rebuild QBX Signal, the local display face. Requires fontTools."""
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from pathlib import Path
import math
import string

# Quadratic outlines on a 1000 unit grid. Stems are 104 units.
glyphs, widths, cmap = {}, {}, {}
def start(c, w, side=46):
    global pen, name, space
    pen = TTGlyphPen(None)
    name = c if c == ".notdef" else "uni%04X" % ord(c)
    if c != ".notdef":
        cmap[ord(c)] = name
    widths[name] = (w + 2 * side, side)
    space = side
def end():
    glyphs[name] = pen.glyph()
def path(*p, hole=False):
    # enforce winding direction, retaining the control of each quadratic
    pts = [v[-2:] for v in p]
    area = sum(x*y2-y*x2 for (x,y),(x2,y2) in zip(pts,pts[1:]+pts[:1]))
    if (area>0) != hole:
        p = [pts[-1]] + [(*p[i][:-2], *pts[i-1]) for i in range(len(p)-1,0,-1)]
    def at(x,y): return (round(x+space), round(y))
    pen.moveTo(at(*p[0]))
    for v in p[1:]:
        if len(v)==2: pen.lineTo(at(*v))
        else: pen.qCurveTo(at(*v[:2]),at(*v[2:]))
    pen.closePath()
def box(x,y,w,h,r=0,hole=False):
    if r==0: path((x,y),(x+w,y),(x+w,y+h),(x,y+h),hole=hole)
    else:
        path((x+r,y),(x+w-r,y),(x+w,y,x+w,y+r),(x+w,y+h-r),
             (x+w,y+h,x+w-r,y+h),(x+r,y+h),(x,y+h,x,y+h-r),
             (x,y+r),(x,y,x+r,y),hole=hole)
def stroke(x,y,u,v,s=104):
    l=math.hypot(u-x,v-y)
    a=(v-y)*s/(2*l)
    b=(x-u)*s/(2*l)
    path((x+a,y+b),(u+a,v+b),(u-a,v-b),(x-a,y-b))
def oval(w=590,h=700,r=217):
    box(0,-6,w,h+12,r)
    box(108,96,w-216,h-192,r-98,True)
def term(w,y):
    path((0,y),(w,y),(w-36,y+100),(0,y+100))
def arch(x,w,h=516):
    path((x,0),(x,510),(x+100,510),(x+100,446),(x+139,h,x+w-164,h),
         (x+w,h,x+w,335),(x+w,0),(x+w-104,0),(x+w-104,311),
         (x+w-104,420,x+w-197,420),(x+104,420,x+104,293),(x+104,0))
def letter_c(w,h,r):
    path((w,h-r+25),(w-108,h-r+25),(w-114,h-94,w-r,h-94),
         (r,h-94),(106,h-94,106,h-r),(106,r),(106,94,r,94),(w-r,94),
         (w-114,94,w-108,r-25),(w,r-25),(w-5,-6,w-r,-6),
         (r,-6),(0,-6,0,r),(0,h-r),(0,h+6,r,h+6),(w-r,h+6),(w-5,h+6,w,h-r+25))
def letter_s(w,h,s):
    m=h/2
    path((w-6,h-s*1.65),(w-s-10,h-s*1.65),(w-s-13,h-s,w-1.95*s,h-s),
         (s*1.9,h-s),(s,h-s,s,h-s*1.83),(s,m+s*.67,2*s,m+s*.59),
         (w-s*1.69,m+s*.37),(w,m+s*.25,w,s*1.53),(w,-5,w-s*1.8,-5),
         (s*1.86,-5),(0,-5,0,s*1.67),(s+3,s*1.67),(s+6,s-2,s*1.86,s-2),
         (w-s*1.88,s-2),(w-s,s-2,w-s,s*1.73),(w-s,m-s*.64,w-2*s,m-s*.57),
         (s*1.7,m-s*.35),(0,m-s*.25,0,h-s*1.57),(0,h+5,s*1.85,h+5),
         (w-1.85*s,h+5),(w-8,h+5,w-6,h-s*1.65))
def bowl(y,h,w):
    box(0,y,w,h,176)
    box(103,y+98,w-206,h-196,78,True)
start(".notdef",500);box(0,0,500,700);box(55,55,390,590,0,True);end()
start(" ",258,0);end()
start("A",654,19);path((0,0),(258,700),(396,700),(654,0),(536,0),(326,591),(116,0));box(162,153,330,99);end()
start("B",571);bowl(0,403,571);bowl(304,396,550);box(0,0,106,700);end()
start("C",583);letter_c(583,700,221);end()
start("D",599);box(0,0,599,700,226);box(105,101,386,498,123,True);box(0,0,106,700);end()
for c in "EF":
    start(c,514);box(0,0,107,700);term(518,600);box(0,309,448,98)
    if c=="E":box(0,0,514,100)
    end()
start("G",593);letter_c(593,700,211);box(305,273,288,95);box(490,146,103,206);end()
start("H",592);box(0,0,108,700);box(484,0,108,700);box(80,305,422,100);end()
start("I",110,65);box(0,0,110,700);end()
start("J",494);path((0,191),(106,191),(106,98,206,98),(287,98),(386,98,386,218),(386,700),(494,700),(494,212),(494,-6,288,-6),(200,-6),(0,-6,0,191));end()
start("K",584);box(0,0,107,700);path((60,335),(431,700),(575,700),(226,360),(590,0),(439,0),(149,290),(60,200));end()
start("L",483);box(0,0,108,700);box(0,0,483,100);end()
start("M",744);path((0,0),(0,700),(149,700),(372,196),(595,700),(744,700),(744,0),(638,0),(638,524),(420,48),(324,48),(106,524),(106,0));end()
start("N",602);box(0,0,106,700);box(496,0,106,700);path((0,700),(124,700),(602,0),(478,0));end()
for c in "OQ":
    start(c,619);oval(619,700,236)
    if c=="Q":path((333,255),(464,255),(675,-11),(538,-11))
    end()
for c in "PR":
    start(c,557);bowl(246,454,557);box(0,0,106,700)
    if c=="R":path((256,293),(387,293),(587,0),(459,0))
    end()
start("S",549);letter_s(549,700,102);end()
start("T",590,24);box(0,598,590,102);box(241,0,108,630);end()
for c,w,h,r,s in [("U",592,700,220,108),("u",475,510,184,103)]:
    start(c,w);path((0,h),(s,h),(s,r),(s,94,r,94),(w-r,94),(w-s,94,w-s,r),(w-s,h),(w,h),(w,r),(w,-6,w-r,-6),(r,-6),(0,-6,0,r))
    if c=="u":box(w-101,0,101,190)
    end()
for c,h,w in [("V",700,632),("v",510,496),("Y",700,610),("y",510,496)]:
    start(c,w,16);bottom=269 if c=="Y" else 0
    path((0,h),(117,h),(w/2,bottom+101),(w-117,h),(w,h),(w/2+57,bottom),(w/2-57,bottom))
    if c=="Y":box(w/2-53,0,106,310)
    if c=="y":path((w/2+57,0),(w/2-12,-182),(w/2-122,-182),(w/2-54,0))
    end()
for c,h,w in [("W",700,880),("w",510,728)]:
    start(c,w,20);path((0,h),(112,h),(w*.27,134),(w*.5-54,h),(w*.5+54,h),(w*.73,134),(w-112,h),(w,h),(w*.73+64,0),(w*.73-64,0),(w*.5,h-160),(w*.27+64,0),(w*.27-64,0));end()
for c,h,w in [("X",700,611),("x",510,475)]:
    start(c,w,24);path((0,0),(128,0),(w,h),(w-128,h));path((0,h),(128,h),(w,0),(w-128,0));end()
for c,h,w in [("Z",700,565),("z",510,450)]:
    start(c,w);box(0,h-96,w,96);box(0,0,w,96);path((0,94),(127,94),(w,h-94),(w-127,h-94));end()
for c in "abdgopq":
    start(c,487,40);oval(487,510,188)
    if c in "agqd":box(386,-182 if c in "gq" else 0,101,692 if c in "gq" else 710 if c=="d" else 510)
    if c in "bp":box(0,-182 if c=="p" else 0,104,692 if c=="p" else 710)
    if c=="g":box(69,-182,384,87)
    end()
start("c",464,37);letter_c(464,510,184);end()
start("e",474,37);letter_c(474,510,178);box(30,218,444,83);box(372,231,102,134);end()
start("f",316,18);path((73,0),(73,554),(73,714,237,714),(316,714),(316,620),(251,620),(176,620,176,550),(176,0));box(0,414,304,96);end()
for c in "hn":
    start(c,478);arch(0,478)
    if c=="h":box(0,412,104,298)
    end()
start("m",760);arch(0,432);arch(328,432);end()
for c in "ilj":
    start(c,104,56);box(0,0,104,710 if c=="l" else 510)
    if c!="l":box(-2,600,108,104,12)
    if c=="j":path((0,0),(104,0),(104,-184,-64,-184),(-109,-184),(-109,-92),(-62,-92),(0,-92,0,0))
    end()
start("k",461);box(0,0,104,710);path((78,278),(319,510),(454,510),(205,270),(465,0),(330,0),(138,204),(78,142));end()
start("r",316);path((0,0),(0,510),(99,510),(99,427),(146,518,278,518),(316,518),(316,410),(255,410),(104,410,104,244),(104,0));end()
start("s",436,36);letter_s(436,510,86);end()
start("t",325,21);path((74,662),(178,686),(178,166),(178,94,252,94),(325,94),(325,0),(229,0),(74,0,74,156));box(0,415,325,95);end()
for c in "0123456789":
    start(c,512,54)
    if c=="0":oval(512,700,214);stroke(114,112,398,586,53)
    if c=="1":path((43,516),(249,700),(349,700),(349,0),(240,0),(240,561),(106,439));box(60,0,435,96)
    if c=="2":path((0,504),(0,706,214,706),(316,706),(512,706,512,526),(512,419,389,328),(116,101),(512,101),(512,0),(0,0),(0,127),(325,400),(406,464,406,519),(406,607,300,607),(212,607),(104,607,104,504))
    if c=="3":
        path((0,700),(511,700),(511,603),(306,395),(512,414,512,212),(512,-6,303,-6),(196,-6),(0,-6,0,184),(104,184),(104,95,206,95),(296,95),(404,95,404,209),(404,310,296,310),(164,310),(164,398),(368,601),(0,601))
    if c=="4":box(317,0,106,700);path((0,245),(293,700),(411,700),(121,245));box(0,156,512,100)
    if c=="5":path((23,700),(490,700),(490,602),(120,602),(110,439),(311,439),(512,439,512,230),(512,-6,309,-6),(184,-6),(0,-6,0,175),(108,175),(108,94,205,94),(290,94),(404,94,404,218),(404,339,290,339),(8,339))
    if c=="6":bowl(-5,448,512);path((0,183),(0,471),(0,706,224,706),(410,706),(410,606),(226,606),(103,606,103,464),(103,183))
    if c=="7":path((0,700),(512,700),(512,583),(219,0),(99,0),(406,599),(0,599))
    if c=="8":bowl(0,399,512);bowl(301,399,512)
    if c=="9":bowl(257,448,512);path((512,517),(512,229),(512,-6,288,-6),(102,-6),(102,94),(286,94),(409,94,409,236),(409,517))
    end()

assert all(ord(c) in cmap for c in string.ascii_letters+string.digits)
fb=FontBuilder(1000,isTTF=True)
fb.setupGlyphOrder(list(glyphs))
fb.setupCharacterMap(cmap)
fb.setupGlyf(glyphs)
fb.setupHorizontalMetrics(widths)
fb.setupHorizontalHeader(ascent=940,descent=-240)
fb.setupNameTable(dict(familyName="QBX Signal",styleName="Regular",uniqueFontIdentifier="QBX Signal 1.0",fullName="QBX Signal",psName="QBXSignal-Regular",version="Version 1.0"))
fb.setupOS2(sTypoAscender=940,sTypoDescender=-240,usWinAscent=940,usWinDescent=240,sCapHeight=700,sxHeight=510,usWeightClass=600)
fb.setupPost()
fb.font["head"].created=fb.font["head"].modified=3870000000
fb.font.recalcTimestamp=False
fb.font.flavor="woff"
fb.save(Path(__file__).resolve().parents[1]/"app/type/qbx-signal.woff")
