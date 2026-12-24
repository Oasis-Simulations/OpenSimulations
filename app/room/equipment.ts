import { Vector3 } from 'three';
import { Parts } from './parts';
import type { Plan, Unit } from './plan';

const ink = '#233847', graphite = '#344e61', black = '#0f202e', steel = '#8194a1';
const white = '#ebeff1', gray = '#c2ced5', teal = '#167980', gold = '#e4a444';

export function roomParts(plan: Plan) {
  const p = new Parts();
  const { width: w, length: d } = plan;
  const points = new Map<string, Vector3>();
  p.box(0,-.29,0,w-.24,.31,d-.24,'#637886');
  p.box(0,-.125,0,w,.25,d,'#d2dce2');
  p.box(0,-.205,0,w+.015,.028,d+.015,'#8c9da9');
  p.shadow(w*1.37, d*1.37, -.47);
  for (let x = -Math.floor(w/2); x < w/2; x++) p.box(x,0,0,.014,.005,d, '#aebec8');
  for (let z = -Math.floor(d/2); z < d/2; z++) p.box(0,0,z,w,.005,.014, '#aebec8');
  for (const s of [-1, 1]) {
    p.box(s * (w/2-.24),.004,0,.08,.008,d-.4, white);
    p.box(0,.004,s * (d/2-.24),w-.4,.008,.08, white);
    p.box(s * (w/2-.37),.004,0,.04,.008,d-.7, steel);
    for (let z = -d/2 + 1; z < d/2; z += 1.05) p.box(s*(w/2-.31),.012,z,.22,.016,.044,steel);
  }

  for (const u of plan.units) {
    p.x = u.x;
    p.z = u.z;
    const { width: w, height: h, length: d, kind } = u;
    const z = d / 2;
    p.shadow(w * 1.55 + .5, d * 1.7 + .62);
    for (const s of [-1,1]) {
      p.box(s*(w/2-.09),.017,z+.44,.38,.014,.065,gold);
      p.box(s*(w/2+.067),.017,z+.25,.065,.014,.38,gold);
    }
    if (kind === 'rack-row') {
      p.box(0,.02,z+.8,w,.02,.48,steel);
      for (let i = 0; i < 9; i++) p.box(0,.04,z+.62+i*.045,w-.05,.02,.02,gray);
    }
    p.id = u.id;
    p.box(0,.085,0,w+.06,.17,d+.06,graphite);
    p.box(0,.164,0,w,.025,d,black);
    if (kind === 'pump' || kind === 'motor') motor(p);
    else if (kind === 'rack-row') rack(p, u);
    else {
      const body = kind === 'generator' ? '#d7a347' : kind === 'ups' ? graphite : kind === 'transformer' ? '#65928d' : gray;
      p.box(0,h/2+.055,0,w-.04,h-.2,d-.04,body);
      p.box(0,h-.055,0,w,.105,d,kind === 'generator' ? '#f6c762' : body);
      p.box(0,h-.117,0,w,.022,d,ink);
      switch (kind) {
        case 'lineup': board(p,u,points); break;
        case 'generator': generator(p,u); break;
        case 'utility':
        case 'transformer': service(p,u); break;
        case 'crah':
        case 'chiller': cooling(p,u); break;
        default: cabinet(p,u);
      }
    }
    p.id = undefined;
  }
  return { parts: p, points };
}

function grille(p: Parts, x: number, y: number, z: number, w: number, h: number, count: number, color = steel) {
  p.box(x,y,z,w,h,.045,ink);
  for (let i=0; i<count; i++) p.box(x,y-h/2+(i+.5)*h/count,z+.03,w-.035,h/count*.48,.04,color);
}

function display(p: Parts, x: number, y: number, z: number, w: number) {
  p.box(x,y,z,w,w*.68,.055,black);
  p.box(x-.06*w,y+.07*w,z+.031,.7*w,.36*w,.018,'#608d9e');
  p.box(x-.13*w,y+.14*w,z+.044,.42*w,.036*w,.01,'#dbf7ea');
  p.lamp(x+.34*w,y-.2*w,z+.038,w*.12,w*.1,.025);
}

function board(p: Parts, u: Unit, points: Map<string, Vector3>) {
  const n = Math.round(u.width/.85);
  const z = u.length / 2;
  const bus = u.ids.filter(i => !u.cells.includes(i));
  for(let i=0; i<n; i++) {
    const x = (i-(n-1)/2)*.85;
    p.id = bus[Math.floor(i*bus.length/n)] ?? u.id;
    p.box(x,1.985,z,.824,.255,.08,graphite);
    p.lamp(x,1.99,z+.055,.64,.048,.04);
    p.box(x,2.247,0,.815,.036,u.length-.07,white);
    for (let j=0; j<5; j++) p.box(x,2.27,-.25+.045*j,.56,.016,.025,steel);
    for(let j=0; j<2; j++) {
      const id = u.cells[i*2+j];
      const y = 1.43-j*.84;
      p.id = id ?? u.id;
      p.box(x,y,z,.825,.815,.095,white);
      p.box(x+.343,y,z+.058,.029,.18,.055,graphite);
      if (!id) {
        grille(p,x,y-.23,z+.044,.52,.17,5);
        continue;
      }
      points.set(id, new Vector3(u.x+x,y,u.z+z+.08));
      p.box(x-.024,y,z+.062,.48,.34,.065,ink);
      p.box(x-.024,y,z+.106,.39,.215,.05,black);
      p.box(x+.06,y,z+.15,.095,.14,.075,gray);
      p.lamp(x-.14,y+.03,z+.15,.088,.066,.025);
      p.plate(x,y+.27,z+.052,.52);
      p.box(x-.16,y-.28,z+.055,.19,.07,.02,gold);
    }
  }
  p.id = u.id;
}

function generator(p: Parts, u: Unit) {
  const z = u.length/2;
  p.box(0,.295,0,u.width,.25,u.length,ink);
  p.box(0,.43,z,u.width,.044,.03,white);
  grille(p,-1.38,1.12,z,1.04,1.21,15,graphite);
  for (let i=0; i<3; i++) {
    const x = -.34 + i*.89;
    p.box(x,1.12,z,.864,1.32,.065,'#f4c265');
    p.box(x+.29,1.04,z+.04,.047,.24,.06,black);
    p.box(x-.16,.65,z+.04,.26,.12,.016,white);
  }
  display(p, -.38,1.35,z+.045,.42);
  p.plate(.55,1.55,z+.038,.59);
  p.drum(-.95,2.15,-.24,.18,1.38,graphite,'x');
  for(const x of [-1.44,-.45]) p.drum(x,2.05,-.24,.087,.36,steel);
  p.drum(-1.59,2.31,-.24,.09,.37,ink);
  p.drum(-1.59,2.505,-.24,.12,.04,steel);
  for (let i=0; i<13; i++) p.box(u.width/2,.64+i*.082,0,.06,.045,1.18,graphite);
}

function fan(p: Parts, x: number, h: number, r: number) {
  p.drum(x,h+.016,0,r,.072,steel);
  p.drum(x,h+.058,0,r*.9,.035,black);
  for (let i=0;i<6;i++) p.box(x,h+.086,0,r*1.73,.019,r*.08,graphite,i*Math.PI/6);
  p.drum(x,h+.11,0,r*.23,.044,gray);
}

function cooling(p: Parts, u: Unit) {
  const {width:w, height:h, length:d} = u;
  for(const s of [-1,1]) {
    fan(p,s*w*.245,h,w*.21);
    grille(p,s*w*.25,h*.5,d/2,w*.466,h*.59,13,graphite);
  }
  p.box(0,h*.85,d/2,w,.21,.066,teal);
  p.plate(0,h*.85,d/2+.04,.61);
  p.lamp(w*.4,h*.85,d/2+.045,.12,.07,.025);
}

function motor(p: Parts) {
  p.drum(-.23,.56,0,.314,.94,teal,'x');
  for (let i=0; i<12; i++) p.drum(-.64+i*.073,.56,0,.34,.035,'#4f999d','x');
  p.drum(.37,.56,0,.119,.37,ink,'x');
  p.drum(.555,.57,0,.314,.29,graphite,'x');
  p.drum(.56,.91,0,.126,.37,teal);
  p.drum(.56,1.108,0,.19,.06,steel);
  p.box(-.25,.875,0,.5,.18,.36,graphite);
  p.plate(-.25,.875,.184,.4);
  p.lamp(-.53,.84,.055,.05,.08,.12);
}

function rack(p: Parts,u: Unit) {
  const h = u.height, z = u.length / 2;
  for(let i=0; i<6; i++) {
    const x = (i-2.5)*.685;
    p.box(x,h/2+.074,0,.666,h-.148,2*z,ink);
    p.box(x,h/2+.06,z,.592,h-.31,.054,black);
    p.box(x,h,0,.625,.022,1.16,graphite);
    p.box(x,h+.017,-.29,.44,.023,.26,black);
    p.box(x,h-.078,z+.02,.59,.075,.045,teal);
    p.plate(x,h-.204,z+.03,.412);
    for(let j=0; j<14; j++) {
      const y=.32+j*.117;
      p.box(x,y,z+.033,.546,.091,.028,j%4 ? graphite : '#506778');
      p.lamp(x-.185,y,z+.052,.068,.026,.015);
      p.box(x+.068,y,z+.052,.296,.032,.016,black);
    }
  }
}

function service(p: Parts,u: Unit) {
  const {width:w, height:h, length:d} = u;
  const utility = u.kind === 'utility';
  for(const s of [-1,1]) {
    p.box(s*w/4,h/2,d/2,w*.48,h-.39,.065,utility ? white : '#81a69f');
    p.box(s*.074,h/2,d/2+.06,.042,.21,.065,ink);
    grille(p,s*w/4,.46,d/2+.046,w*.34,.28,5);
    for(let i=0; i<10; i++) p.box(s*w/2,h/2,(i-4.5)*.105,.108,h-.55,.047,utility ? steel : '#537d79');
  }
  for(let i=-1; i<=1; i++) {
    p.drum(i*.39,h+.166,-.18,.085,.38,graphite);
    for(let j=0; j<4; j++) p.drum(i*.39,h+.07+j*.066,-.18,.135,.036,utility ? '#657888' : '#92583d');
    p.drum(i*.39,h+.374,-.18,.072,.076,gold);
  }
  p.plate(-w/4,h-.4,d/2+.04,.57);
  display(p,w/4,h-.58,d/2+.05,.41);
  p.box(-w/4,h*.59,d/2+.045,.25,.17,.024,gold);
}

function cabinet(p: Parts,u: Unit) {
  const {width:w, height:h, length:d, kind} = u;
  const z = d / 2;
  const ups = kind === 'ups' || kind === 'battery';
  const transfer = kind === 'ats' || kind === 'sts';
  const n = ups ? 2 : 1;
  for(let i=0; i<n; i++) {
    const x = (i - (n-1)/2)*w/n;
    p.box(x,h/2+.016,z,w/n-.046,h-.34,.058,ups ? graphite : white);
    p.box(x+w/n*.395,h*.51,z+.06,.038,.19,.058,ink);
    if (ups) {
      grille(p,x,.658,z+.04,w/n-.146,.86,14,graphite);
      p.lamp(x,h-.225,z+.056,w/n-.18,.038,.04);
    } else {
      grille(p,x,.385,z+.04,w*.69,.165,4);
      p.box(x,h-.232,z+.036,w-.056,.136,.033,transfer ? teal : graphite);
      p.lamp(x-w*.345,h-.232,z+.067,.066,.066,.036);
    }
    p.plate(x,h-.41,z+.038,.58);
    if (transfer) {
      for(const s of [-1,1]) {
        p.box(s*.16,h*.55,z+.047,.204,.32,.064,ink);
        p.box(s*.16,h*.55,z+.09,.104,.064,.092,gray);
      }
      p.box(0,.726,z+.062,.48,.044,.038,gold);
    } else display(p,x,h-.68,z+.063,.387);
  }
}
