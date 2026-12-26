// Pixel artwork for the touch controls. Run from the repo with node web/scripts/stone-ui.mjs.
// No runtime drawing. Each sprite is encoded directly from its pixel grid as lossless WebP.
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { writeHdFiles } from "./hd-files.mjs";

const root = new URL("../public/hd/", import.meta.url);
const sprites = [];
function sprite(name, width, height, draw) {
  const pixels = Buffer.alloc(width * height * 4);
  const dot = (x, y, color) => {
    if (x < 0 || x >= width || y < 0 || y >= height) return;
    pixels.writeUInt32BE(parseInt(color + "ff", 16), (x + y * width) * 4);
  };
  // Pixel charts for the small, hand-drawn details. Dots leave the pixels below intact.
  const stamp = (x, y, rows, inks, flip = false) => rows.forEach((row, j) => {
    [...row].forEach((ch, i) => {
      if (ch !== ".") dot(x + (flip ? row.length - 1 - i : i), y + j, inks[ch]);
    });
  });
  draw(dot, stamp, width, height);
  const file = name + ".webp";
  const output = fileURLToPath(new URL("ui/" + file, root));
  execFileSync("magick", ["-size", width + "x" + height, "-depth", "8", "rgba:-",
    "-define", "webp:lossless=true", output], { input: pixels });
  sprites.push(file);
}

// Sliced 16 pixels in from the edges. Soft patches of ochre in the middle,
// broken chisel cuts around the edge. Light falls from above and left.
sprite("stone-panel", 192, 144, (dot, stamp, w, h) => {
  let seed = 3358;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  const face = ["d2ad55","d8b45b","dcba61","dfbf67","e2c36a","e6c771","ebce79"];
  const light = ["301804","532806","ac6e1b","ffe89a","fff2b2","ffde78","edbe4c","dab052"];
  const shade = ["291202","482007","67340e","864413","a3651f","be832e","d49e41","d7aa4c"];
  const chips = [[0,0,2,1,0,0,-1,-1,1,1,1,0],[0,1,0,0,-1,0,1,1,0,0,0,0]];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const dx = Math.min(x, w - x - 1), dy = Math.min(y, h - y - 1);
    const s = dy < dx ? x : y;
    const dist = Math.floor(Math.min(dx, dy, (dx + dy - 9) * 0.72, (2*dx + dy - 12)*0.46, (dx + 2*dy - 12)*0.46));
    if (dist < 0) continue;
    const lit = dy < dx ? y < h/2 : x < w/2;
    const chip = chips[lit ? 0 : 1][Math.floor((s + (lit ? 1 : 9))/3) % 12];
    const cut = Math.max(0, dist - (dist > 1 ? chip : 0));
    if (cut < 8) {
      const side = (s % 31 < 3 && cut > 3) ? !lit : lit;
      dot(x, y, (side ? light : shade)[cut]);
    } else {
      const field = Math.sin(x*.113 + Math.cos(y*.23)) + Math.cos(y*.14 + x*.05);
      const tone = 3.9 + field*.35 + (random()-.5)*1.2 - Math.max(0, 13 - cut)*.5;
      dot(x, y, face[Math.max(0, Math.floor(tone))]);
    }
  }
  for (let i = 0; i < 76; i++) {
    const x = 11 + Math.floor(random()*(w-22)), y = 10 + Math.floor(random()*(h-20));
    stamp(x, y, i%4 ? ["00","1."] : [".00.","0221",".11."], ["d2ad53","ebcd7b","cda650"]);
  }
  const crack = ["733d12","ad7224","ca9741","f6da80"];
  for (const [x, y, sign] of [[38,4,1],[142,4,1],[82,h-5,-1],[166,h-5,-1]]) {
    [0,1,1,2,2,3,3,2,2,3,4,4,4,5].forEach((v,k) => {
      dot(x+v+1,y+k*sign,crack[3]); dot(x+v,y+k*sign,crack[Math.min(2, k>>2)]);
    });
  }
});

// Two twisted lianas, with tied ends and little leaves at alternate edges.
sprite("vine-links", 32, 14, (dot, stamp) => {
  const cord = ["281303","69340b","a05b15","d6952e","ffe479","77922c","405716"];
  for (const x of [3,24]) {
    for (let y=0;y<14;y++) {
      const twist = ["014210","034310","042130","021430","013420","032310"][y%6];
      stamp(x, y, [twist], cord, x>10);
    }
    for (const y of [0,10]) stamp(x-1,y,[".000000.","03443420","01222210",".000000."],cord);
  }
  const leaf = ["192005","344410","4c7510","7bb70d","c8f32a","fff596"];
  stamp(0,1,[".00....","03400..","054330.","0342210",".032100","..000.."],leaf);
  stamp(22,4,[".....0000.","...003440.","..0345430.",".02343210.","01232100..","000000...."],leaf);
});

// A carved wooden channel with a separate stone slider. Use the same channel for zoom.
function channel(name, on) {
  sprite(name, 46, 18, (dot, stamp, w, h) => {
    const wood = ["2d1405","83420e","efb73d","ad6015","512300","351602"];
    const inside = on ? ["38540a","5b8709","87ba17","a6d927"] : ["4d2209","662e0a","873f0e","994f12"];
    for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
      const dx = Math.min(x,w-x-1), dy = Math.min(y,h-y-1);
      const d = Math.min(dx,dy,Math.floor((dx+dy-4)*.71));
      if (d < 0) continue;
      const bevel = y<9 || x<4 ? wood : ["281204","491f05","6d330b","965213","f2c357","552201"];
      dot(x,y,d<5 ? bevel[d] : inside[Math.min(3,Math.floor((y-5)/2))]);
    }
    const inks = ["361700","fff6bd","f2cd66","9c5b20"];
    if (on) stamp(8,5,[".......11","......112",".....112.","11..112..","111112...","21112....",".212.....","..0......"],inks);
    else if (name === "switch-off") stamp(30,5,["11....11","211..112",".211112.","..1111..",".111111.","112..211","12....21","2......2"],inks);
  });
}
channel("switch-off",false);
channel("switch-on",true);
channel("zoom-track",false);
sprite("stone-knob", 20, 20, (_, stamp) => {
  stamp(0,0,[
    "......0000000.......",
    "....00177777500.....",
    "...0177888876550....",
    "..017886666655410...",
    ".01786655555554410..",
    ".07866555565555410..",
    "0178655555555554310.",
    "0186555555555555430.",
    "0186555555555555430.",
    "0176555555555555430.",
    "0176555555555554430.",
    "0166555555555554330.",
    "0156555555555544320.",
    ".01565555555544420..",
    ".01445555554443310..",
    "..014444444333210...",
    "...0133333332210....",
    "....00122221100.....",
    "......0000000.......",
    "....................",
  ],["2a1406","5d3318","86502b","a97438","ce9d51","f1d488","ffeaa2","fff5bc","fffddc"]);
});
// Overlays for the "selected only" and "when hurt" overhead modes.
sprite("selection-corners",24,24,(dot,stamp) => {
  for (const x of [0,17]) for (const y of [0,17]) {
    const shape = ["0000000","0122220","0233330","023000.","0230...","0230...","0000..."];
    stamp(x,y,y ? shape.reverse() : shape, ["162437","ffffff","a0f7ff","4598bd"], x>0);
  }
});
sprite("bandage",22,22,(_,stamp) => {
  const inks = ["46250b","975420","d39349","f2c575","ffedab","fffbd6"];
  const chart = [
    "..............00....",".............0440...","............043340..",
    "...........04313440.","..........043331430.",".........043133430..",
    "........042333430...",".......043122430....","......043541030.....",
    ".....043554410......","....0435554420......","...0433554420.......",
    "..0431333420........",".0433313210.........","043133210...........",
    "04333210............",".033210.............","..0210..............","...00...............",
  ];
  stamp(1,2,chart,inks);
});

sprite("meter-groove",60,12,(dot, stamp, w, h) => {
  const shades = ["2b1406","71370d","512308","311507","2b1004","2b1004",
                  "2b1004","2b1004","492006","904913","3c1806","ffec9b"];
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const d = Math.min(x,w-1-x, x+Math.min(y,h-1-y)-2, w-3-x+Math.min(y,h-1-y));
    if (d>=0) dot(x,y,d<2 ? shades[0] : shades[y]);
  }
});
sprite("meter-fill",54,8,(dot, stamp, w, h) => {
  const palette = ["bd2714","db4216","e96813","eb921b","f5b932","f5d532",
                   "d7d423","b8cf29","96c619","75b219","55980d","398019"];
  for (let x=0;x<w;x++) for (let y=0;y<h;y++) {
    const value = palette[Math.floor(x*palette.length/w)];
    const ink = y===1 ? "fff8ba" : y>5 ? "683000" : value;
    dot(x,y,ink);
  }
});

// The top stone of the hanging menu. Two upright bones mean pause. Once
// paused, the same stone carries an ivory arrow to return to the map.
const ivory = ["361704","6a340f","a66524","d5933c","edb856","f8d684","fff0b6","fffdda","ffffff"];
sprite("pause-bones", 28, 30, (_, stamp) => {
  const joint = [
    ".000....000.",
    "065500006550",
    "078865567862",
    "067776667751",
    "045676666531",
    "013567655210",
    ".0125664210.",
    "..02565410..",
  ];
  for (const x of [0,16]) {
    stamp(x,0,joint,ivory);
    for (let y=8;y<22;y++) stamp(x+2,y,[y<11 ? "02565410" : "02676410"],ivory);
    stamp(x,22,[
      "..02565410..",
      ".0136765310.",
      "015677665410",
      "057766566631",
      "046541246531",
      "024310012410",
      ".0110..0110.",
      "..00....00..",
    ],ivory);
  }
});
sprite("resume-arrow", 26, 30, (dot) => {
  for (let y=0;y<30;y++) {
    const right = Math.min(25, 3 + Math.round(Math.min(y,29-y)*1.65));
    for (let x=0;x<=right;x++) {
      const edge = Math.min(x, right-x);
      const color = edge < 2 ? 0 : x < 4 ? 7 : right-x < 5 ? (y<15 ? 6 : 2)
        : right-x < 7 ? (y<15 ? 5 : 3) : x < 6 ? 6 : y < 15 ? 5 : 4;
      dot(x,y,ivory[color]);
    }
  }
});
// A knotted vine across opposing corners; the centre stays clear of the glyph.
sprite("vine-knot", 18, 15, (_,stamp) => {
  const stem = ["261507","5b300c","91511a","c78126","f9c545"];
  stamp(0,0,[
    ".......00000000...",
    ".....003443332100.",
    "...003332111112210",
    "..024210000000000.",
    ".024210...........",
    "024210............",
    "03210.............",
    "0210..............",
    "010...............",
    ".0................",
  ], stem);
  const leaves = ["172308","35530c","4b8309","72af0d","a9d80b","dcf952"];
  stamp(0,4,["...0000.","..034410",".0344320","02453210","0342210.","042110..","02100...","010.....","00......"],leaves);
  stamp(5,3,[".00000...","03222300.","014454310",".01234320","...001230",".....0000"],leaves);
  stamp(3,5,["..00..",".0330.","034320","043210","132210","02310.",".010..","..0..."],leaves);
  stamp(4,2,[".0000..","024420.","0143210","021210.",".0000.."],stem);
});

// Carved green cross for a vacant squad. The count hangs on a short strip of hide.
sprite("squad-plus", 15, 15, (_, stamp) => {
  stamp(0,0,[
    "......0000.....",".....012310....",".....014510....",".....014510....",
    ".....014510....",".0000014510000.","012222245522210","014444444444510",
    "015555545555510",".0111144511110.","..00001451000..",".....014510....",
    ".....014510....",".....011110....","......0000....."
  ], ["291604","314507","d9fc81","adf23e","91d521","4f8f0c"]);
});
sprite("squad-hide", 26, 16, (dot, stamp, w, h) => {
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const edge = Math.min(x,w-1-x,y,h-1-y,x+y-4,w-1-x+y-4,x+h-1-y-4,w+h-2-x-y-4);
    if (edge >= 0) dot(x,y,edge === 0 ? "281104" : edge === 1 ? (y<7 ? "c08a39" : "874718") : "492307");
  }
  for (const x of [2,21]) stamp(x,1,[".00","021","010"],["442008","c09136","ffe59a"]);
});

// Bone inlay on the armoury's small stone button.
sprite("stone-minus", 15, 7, (_, stamp) => {
  stamp(0, 0, [
    ".000.......000.", "012200000002210", "012222222222210",
    "013333333333310", "014444444444410", "011100000001110", ".000.......000."
  ], ["321a04","774414","fff9d6","f9de91","d9a650"]);
});

// A ring of highlighted stones around the footprint. The centre is clear
// so terrain and occupied tiles stay readable through the ghost.
for (const [name, inks] of [
  ["site-ready", ["182907","3c6a08","7ac914","baff3b","f0ffaf"]],
  ["site-blocked", ["490e06","95170a","dd3011","ff6645","ffceb0"]],
]) {
  sprite(name, 48, 32, (dot, stamp, w, h) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + .5 - w/2) / (w/2), v = (y + .5 - h/2) / (h/2);
      const r = Math.hypot(u,v);
      if (r > 1) continue;
      const seam = Math.round(Math.atan2(v,u)*32/Math.PI) % 4 === 0;
      if (r >= .79) {
        const shade = r > .95 || r < .84 ? 0 : seam ? 1 : r > .9 ? 4 : 2;
        dot(x,y,inks[shade]);
      } else if ((x+2*y)%5 === 0) dot(x,y,inks[3]);
    }
    for (const x of [2,39]) for (const y of [3,22]) {
      const corner = ["..000..",".01430.","0134430","0223320",".01210.","..000.."];
      stamp(x,y,corner,inks);
    }
  });
}

// Bone icon for a death in the village. The angry face is reserved for attacks.
sprite("notice-skull", 18, 18, (_, stamp) => {
  stamp(0, 0, [
    "......kkkkkk......",
    "....kkhhhhhhkk....",
    "...khhwwwweeeek...",
    "..khwwwweeeeeesk..",
    "..khwwweeeeeeosk..",
    ".khwwweeeeeeeoosk.",
    ".khweeeeeeeeeoosk.",
    ".kheekkkeekkkossk.",
    ".khekkkkoekkkkosk.",
    ".keekkkkoekkkkosk.",
    "..keokkoeeokkoosk.",
    "..keeeeeskeeeosk..",
    "...kkweokkeoskk...",
    ".....kweeeesk.....",
    ".....kwekesok.....",
    ".....keskosok.....",
    "......kkkkkk......",
  ], { k:"351905", s:"97612f", o:"d49c53", e:"f6d789", w:"fff3c2", h:"fffce5" });
});

// Lashed timber rails. The corners keep their size on both the map
// cards and the live overview. Only the middle 24 pixels repeat.
sprite("map-frame", 64, 64, (dot, stamp, w, h) => {
  const bark = ["281203","713609","f4bb51","cc7e23","ab5914","93400c","5e2705","301502"];
  const rails = (vertical) => {
    for (let t = 2; t < w - 2; t++) {
      for (let d = 0; d < 8; d++) {
        if ((t === 2 || t === w - 3) && (d === 0 || d === 7)) continue;
        const grain = (t + 5*d) % 12;
        const i = t === 2 || t === w - 3 ? 0 :
          (d === 2 && grain < 3 || d === 4 && grain < 5) ? d + 1 :
          d === 5 && grain < 4 ? 3 : d;
        for (const a of [d+2, w-10+d]) dot(vertical ? a : t, vertical ? t : a, bark[i]);
      }
    }
  };
  rails(true);
  rails(false);
  const ink = { k:"321b06", h:"fff1a3", l:"e8bd53", m:"b47a29", b:"77400a",
    s:"214308", g:"478619", a:"88bd22", y:"d4e647" };
  const tie = [
    "...kk...kk...", "..klhkkklhk..", ".kklhlklhlkk.", "klmklhlhlkmlk",
    "khllklhlkllhk", ".kmllklkllmk.", "..kmlhlhlmk..", ".klhlklklhlk.",
    "klhlkmlmklhlk", "kmlkmlklmklmk", ".kkmlkkklmkk.", "..kmk...kmk..", "..kk.....kk..",
  ];
  for (const x of [0,w-13]) for (const y of [0,h-13]) stamp(x,y,tie,ink);
  const sprig = ["......ssss","...sssyaags","..syyaags.","..saagss..",".sgss.....","sags......","sggs......",".ss......."];
  stamp(10, 0, sprig, ink);
  stamp(w-21, h-8, sprig, ink, true);
});

// A stitched hide, sliced at 16px. The centre stays pale behind the speaker's words.
sprite("story-hide", 112, 80, (dot, stamp, w, h) => {
  const cut = [11,8,6,5,4,3,2,2,1,1,1];
  const rim = ["351803","4e270a","9b541b","d6923f","ffdd88","efbb64"];
  for (let y=0; y<h; y++) for (let x=0; x<w; x++) {
    const u=Math.min(x,w-1-x), v=Math.min(y,h-1-y);
    const d=Math.min(u-(cut[v]??0), v-(cut[u]??0));
    if (d<0) continue;
    const grain=(x*7+y*13+x*y*3)%53;
    const shade=d+(d>2 && grain<6 ? 1 : 0);
    const paper = grain===0 ? "f2cf89" : grain<6 ? "f9da97" : "ffdf9f";
    dot(x,y,rim[shade] ?? (d<10 ? "f8cf7e" : paper));
  }
  const stitch={b:"633716",s:"b27530",l:"fff4ad"};
  for(let x=14;x<w-11;x+=10) for(const y of [6,h-9])
    stamp(x,y,["ssbbbs","blllbb",".ssss."],stitch);
  for(let y=14;y<h-12;y+=10) for(const x of [6,w-9])
    stamp(x,y,[".bs","slb","blb","blb","sbs"],stitch);
});

sprite("story-tail", 18, 20, (dot) => {
  for (let x=0;x<18;x++) {
    const top=2+Math.floor(x/5), bottom=Math.min(19,3+x+Math.floor(x/3));
    for(let y=top;y<=bottom;y++) {
      const d=Math.min(y-top,bottom-y)+Math.max(0,x-11);
      dot(x,y,["351803","4e270a","b27530","ffdd88"][d]??"ffdf9f");
    }
  }
});

for(const active of [false,true]) {
  sprite(active?"story-amber":"story-pebble",12,10, (dot, stamp) => {
    stamp(0,0,["....kkkkk...","..kklllmkk..",".klhhlllmmk.",".klhllmmmkk.",
      "klllmmmmmssk","klmmmmmssssk","kmmmmsssssks",".kssssssskk.",
      "..kkkkkkk...","............"],active ?
      {k:"562007",s:"b34509",m:"ff8c0b",l:"ffdc30",h:"fffac4"} :
      {k:"492f1b",s:"71604c",m:"a5977d",l:"d8c6a5",h:"fff2cd"});
  });
}

// A gold cup with loop handles, also used in the victory wreath. The chart is
// the left half, with a dimmer reflection on the right side of the bowl.
sprite("score-cup", 32, 32, (_, stamp) => {
  const half = [
    "................",
    ".....kkkkkkkkkkk",
    "....kwwwwwwwwwww",
    "....kwlllllllyyy",
    "..kkkkbbbbbbbbbb",
    ".khhlkbywhlyyyyy",
    "khlyykbywhlyyyyy",
    "klobkkbywhlyyyyy",
    "kyok.kbywhlyyyyy",
    "kyok.kbywhlyyyyy",
    "kyok..kylhlyyyyy",
    "klybk.koywhlyyyy",
    ".klybkkoywhlyyyy",
    "..klyybkoywhlyyy",
    "...kblybkoywhlyy",
    "....kkbbbkoyylly",
    "......kkkkboyyyy",
    "..........kkbooo",
    "............kkkk",
    "............khly",
    "...........khllh",
    "...........kyyyo",
    "............kbbk",
    "............klyo",
    "...........khlly",
    ".........kkhllly",
    "........khllllly",
    ".......kbbbbbbbb",
    ".......khllyyyyy",
    ".......kbooooooo",
    ".......kkkkkkkkk",
    "................",
  ];
  const gold = {k:"351403",b:"8c3804",o:"d66a08",y:"ffb911",l:"ffe459",h:"fff394",w:"ffffe3"};
  stamp(0,0,half,gold);
  stamp(16,0,half,{...gold,w:"fff587",h:"ffca2c",l:"f3910f",y:"fba90d",o:"b15104"},true);
  stamp(13,8,["...h...", "..hhh..", ".hhwhh.", "hhwwwhh", ".hhwhh.", "..hhh..", "...h..."],gold);
});

sprite("score-ruin", 32, 32, (_, stamp) => {
  const ink = {k:"321502",s:"6b310b",b:"a9510e",o:"e5911a",y:"ffc93d",l:"ffe582",
    d:"42332a",g:"756555",m:"a99e88",h:"f7e9c6"};
  stamp(2,2,[
    "...........kk....kk.........",
    "..........kybk..kok.........",
    "...........kookkok..........",
    "............koysk...........",
    "...........klyybk...........",
    "..........klyyyook..........",
    ".........klyyyoobsk.........",
    ".........klyyookkkk.........",
    "........klyookk.............",
    ".......klyobssk.............",
    "......klyyyobbbk............",
    ".....klyyyookkkk............",
    ".....klyyok.................",
    "....klyyoook.......kk.......",
    "...klyyookkk..kk..kybk......",
    "..klyyook.....kbkklyook.....",
    ".klyyyobkk....koylyyobsk....",
    "klyyyobbbbk..klyyoyobbbsk...",
    "koyyookkkkk.kyyyobobbbbssk..",
    "kkbook.....kyyoobbbbbsssssk.",
    "..kk.......kkkkkkskkkkkkkkk.",
  ],ink);
  const rock = ["..kkk..",".khhmk.","khmmmgk","kmmggdk",".kdddk.","..kkk.."];
  for (const [x,y] of [[0,21],[25,21],[5,23],[20,23],[10,22],[15,25],[8,25]]) stamp(x,y,rock,ink);
  stamp(21,3,["...kk.", "..khgk", "..kmgk", "...kk.", ".kk...", "khgk..", "kgdk..", ".kk..."],ink);
});

// Two boughs frame the cup. The feathered ends flare slightly outwards.
sprite("end-wreath", 80, 44, (_, stamp) => {
  const leaves = {k:"213008",s:"3b620b",g:"679710",l:"afd62a",y:"f6ed5b",b:"714214",o:"d99420",w:"fff8a4"};
  const leaf = ["kk.............","kykkk..........","klyllkk........",".klglllkk......",
    ".klggglllk.....","..kgsgggllk....","...kgssggllk...","....kkgssglk...",
    "......kkgsggk..","........kkgsk..","..........kkk.."];
  const spark = ["...w...","..wyw..",".wyyyw.","wyywyyw",".wyyyw.","..wyw..","...w..."];
  for (const flip of [false,true]) {
    const place = (x,y,rows) => stamp(flip ? 80-x-rows[0].length : x,y,rows,leaves,flip);
    for (let x=9;x<40;x++) {
      const y=36-Math.round((40-x)**2/48);
      place(x,y,["kk","oo","bb","kk"]);
    }
    for (const [x,y] of [[4,8],[0,16],[4,23],[11,28],[19,31],[27,32]]) place(x,y,leaf);
    place(13,1,spark);
    place(3,1,[".y.","ywy",".y."]);
  }
});

// The campaign scroll. Tiny tracks connect the village to a red cross.
sprite("menu-scroll", 44, 42, (dot, stamp) => {
  const hide = ["301402","743204","be6c18","e5972e","ffcb63","ffe492","fff3bb"];
  for (let y=5;y<37;y++) {
    const left = 5 + Math.round(1.7*Math.sin((y-5)*.16));
    const right = left + 32 + (y===13 || y===24 ? -2 : 0);
    for (let x=left;x<=right;x++) {
      const edge = Math.min(x-left,right-x);
      const shade = edge < 5 ? [0,1,3,6,4][edge] : y<10 || y>31 ? 3 : (x*7+y*3)%17===3 ? 4 : 5;
      dot(x,y,hide[shade]);
    }
  }
  for (const y of [0,31]) {
    const x = y ? 0 : 2;
    for (let i=7;i<38;i++) {
      for (let j=0;j<10;j++) {
        const t = [0,2,4,6,5,4,3,2,1,0][j];
        dot(x+i,y+j,hide[t===0 ? 0 : Math.max(1,t - (i>34 || (i+j*2)%13<3 ? 1:0))]);
      }
    }
    stamp(x,y,["....00000..","..002554200",".0256655420",".0465211421","04531130320",
      "04510330310","03410200110","0231000110.",".012111110.","..0011100..","....000...."],hide);
    stamp(x+35,y,[".0000.","012420","024652","025642","024532","023421","023310","012210",".0110.","..00.."],hide);
  }
  const ink={k:"683109",b:"ad5515",c:"ad1709",r:"f3330c",g:"4e7519",l:"94af22",h:"faf4cf"};
  stamp(11,12,["....kk......","...khbk..k..","..khbbkkkhk.",".khbbbbkhbbk","kkkkkkkkkkkk"],ink);
  stamp(27,11,["cc....cc","crccccrc",".crrrrc.","..crrc..",".crrrrc.","crccccrc","cc....cc"],ink);
  stamp(8,22,["....kk.....","...khbk....","..khbbbk...","..kbbbbk...","..kkkkkk...","...khkk....","..ggggggg.."],ink);
  stamp(26,21,["......g...",".....glg..","..g..glg..",".glgglllg.",".glgglllg.","glllg.g...","..g...k...","..k......."],ink);
  for (const [x,y] of [[15,20],[19,18],[23,19],[21,23],[19,27],[23,28],[26,25],[26,21],[28,18]]) {
    stamp(x,y,["kk","kk"],ink);
  }
});

// Light bone inlay in a dark, uneven stone.
sprite("menu-info", 32, 34, (dot, stamp, w, h) => {
  const rock = ["271506","4f3627","e6d6ae","a99882","796a5a","54473e","473a33"];
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const u = Math.min(x,w-1-x), v = Math.min(y,h-1-y);
    const d = Math.min(u,v,Math.floor((u+v-7)/1.45));
    if (d<0) continue;
    const lit = y<h/2 && v<u || x<w/2 && u<=v;
    const shade = d<2 ? 0 : d<5 ? (lit ? d : 7-d) : ((x*3+y*5)%19===2 ? 5 : 6);
    dot(x,y,rock[shade]);
  }
  stamp(9,4,[
    ".....0000.....","....065550....","...06766530...","...05665420...",
    "...04554320...","....032220....",".....0000.....","..............",
    "..00000000....",".0666665530...",".0455554430...",".0222655430...",
    "..000655430...","....0655430...","....0655430...","....0655430...",
    "....0655430...","....0655430...","....0655430...","..00065543000.",
    ".0655555544430",".0544444433320",".0322222222210","..00000000000.",
  ],ivory);
});

// A bark rail beneath the leaves. The ends keep their shape on the shorter two-choice menu.
sprite("menu-rail", 144, 14, (dot, stamp, w, h) => {
  const log = ["271103","512007","98440c","da7922","ffcd64","eca53b","bd6314","863809","5b2608"];
  for(let x=0;x<w;x++) for(let y=0;y<h;y++) {
    const u=Math.min(x,w-1-x), v=Math.min(y,h-1-y);
    if (u+v<4) continue;
    const grain = (x + Math.floor(2*Math.sin(x/8)) + y*11)%27;
    const shade = u+v===4 || !u || !v ? 0 : u<4 ? [0,2,4,1][u] :
      grain<6 && y>3 && y<10 ? 7 : [0,1,3,4,5,6,5,6,7,6,7,8,1,0][y];
    dot(x,y,log[shade]);
  }
  for (const x of [7,w-15]) for (let y=0;y<h;y++)
    stamp(x,y,[(y%4<2 ? "04310431" : "05420542")], log);
});

const manifest = JSON.parse(readFileSync(new URL("manifest.json", root)));
manifest.ui = [...new Set([...manifest.ui, ...sprites])];
writeFileSync(new URL("manifest.json", root), JSON.stringify(manifest));
writeHdFiles();
