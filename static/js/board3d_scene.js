// ===========================================================================
// board3d_scene.js - Umgebung fuer die 3D-Ansicht (Minimal, Klassisch, Geist)
// ---------------------------------------------------------------------------
// Wird von board3d.js erst geladen, wenn eine Umgebung gewaehlt ist. Liefert:
//  * eigenes Holzbrett (Furnier, profilierter Rahmen, Intarsien) passend zu den Brett-Skins
//  * Tisch und Stuhl (Klassisch, Daten in static/scene3d/klassisch.json), Geisterzimmer
//  * geschlagene Figuren neben dem Brett, Pult mit den Zuegen, Bewertungsbalken nach dem Loesen
// Die Figuren und die Bedienung bleiben bei board3d.js. Einheit: 1 Feld = 1, Brettoberflaeche y = 0.
// Liest window.__ptState (app.js) fuer Zuege und Status und window.__ptEval fuer Engine-Werte.
// ===========================================================================
export function createScenery(T, ctx) {
  const renderer = ctx.renderer, scene = ctx.scene, TAU = Math.PI * 2;
  const ANI = renderer.capabilities.getMaxAnisotropy();
  let calm = false;
  const envRoot = new T.Group(); envRoot.visible = false; scene.add(envRoot);
  const lightsG = new T.Group(); envRoot.add(lightsG);
  const TABLE_Y = -0.5, FLOOR_Y = -13;
  const R = (seed) => { let x = seed; return () => (x = (x * 16807) % 2147483647) / 2147483647; };
  const lerp = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  // ------------------------------------------------------------- Holz backen
  // Maserung wird einmal auf der Grafikkarte in Texturen gerechnet (Farbe + Hoehe/Rauheit)
  const GL = `precision highp float; varying vec2 vUv; uniform float OUT,M; float WARP=1.; uniform vec3 C[8];
  float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
  float fb(vec2 p){return vn(p)*.5+vn(p*2.03+7.1)*.27+vn(p*4.1+3.7)*.15+vn(p*8.3+1.3)*.08;}
  // p.x laeuft mit der Faser
  vec4 wood(vec2 p,float sd,vec3 hi,vec3 lo,float rf,float pore,float fig){
    vec2 q=p+vec2(sd*17.3,sd*9.7);
    float wob=fb(vec2(q.x*.20,q.y*.5))*2.4+fb(vec2(q.x*.65,q.y*1.3)+11.)*.45;
    float k=fract((q.y+wob*1.15*WARP)*rf), ring=smoothstep(0.,.72,k)*(1.-smoothstep(.84,1.,k));
    float ro=h1(vec2(floor(q.y*62.),3.)),r2=h1(vec2(floor(q.y*88.+.5),9.));
    float fib=vn(vec2(q.x*1.3+ro*23.,q.y*62.))*.55+vn(vec2(q.x*2.9,q.y*133.)+5.)*.45;
    float pv=fract(q.y*88.+.5),po=smoothstep(.72,.95,vn(vec2(q.x*2.3+r2*41.,r2*57.)))*(1.-abs(pv*2.-1.))*pore;
    float fl=(vn(vec2(q.x*3.1+q.y*.9,q.y*.8)+71.)-.5)*fig, tone=fb(vec2(q.x*.13,q.y*.33)+53.)-.5;
    vec3 c=mix(hi,lo,clamp(ring*.62+tone*.75+.12,0.,1.));
    c*=1.+(fib-.5)*.24+fl*.28; c*=1.-po*.38;
    return vec4(c,.62-ring*.07+(fib-.5)*.10-po*.38);
  }
  // Furnier: schlichte, gerade Maserung mit unregelmaessigen Jahresringen, wenige leichte Fladern. p.x laeuft mit der Faser
  vec4 veneer(vec2 p,float sd,vec3 hi,vec3 lo,float fr,float pore,float cath){
    float u=p.x,v=p.y,s1=h1(vec2(sd,1.3)),s2=h1(vec2(sd,7.9)),s3=h1(vec2(sd,4.1)),u0=u-(s1*3.-1.);
    float B=v+(s1-.5)*.12*u+(s2-.5)*cath*u0*u0+(vn(vec2(u*.28+sd*9.,v*.5+sd*3.))-.5)*.13;
    float k=B*fr+vn(vec2(B*2.6+sd*31.,.5))*fr*.32+vn(vec2(B*9.+sd*13.,1.5))*1.1,id=floor(k),f=fract(k);
    float a=h1(vec2(id,sd+2.)),late=smoothstep(.25,.9,f)*(1.-smoothstep(.93,1.,f))*(.25+.75*a);
    float strk=vn(vec2(B*1.9+sd*5.,u*.05+sd))*.6+vn(vec2(B*6.5+sd*8.,u*.09+sd))*.4;
    float ro=h1(vec2(floor(v*96.),sd)),fib=vn(vec2(u*1.1+ro*23.,v*96.))*.55+vn(vec2(u*2.3+sd,v*210.))*.45;
    float r2=h1(vec2(floor(v*74.),sd+9.)),pv=fract(v*74.),po=smoothstep(.70,.93,vn(vec2(u*3.1+r2*41.,r2*57.)))*(1.-abs(pv*2.-1.))*pore*(1.-late*.7);
    vec3 c=mix(hi,lo,clamp(late*.50+(strk-.5)*.95+.26+(s3-.5)*.22,0.,1.));
    c*=1.+(fib-.5)*.16;c*=1.-po*.42;
    return vec4(c,.62-late*.05+(fib-.5)*.06-po*.35);
  }
  vec4 marble(vec2 p,float sd,vec3 hi,vec3 lo){vec2 q=p*.42+sd*13.;float w=fb(q*1.2)*1.1+fb(q*4.)*.22;
    float v1=1.-abs(2.*fract(q.x*.55+q.y*.38+w)-1.),v2=1.-abs(2.*fract(q.x*.9-q.y*1.1+w*1.3+.3)-1.);
    float t=pow(v1,26.)*.75*smoothstep(.3,.65,fb(q*2.3+4.))+pow(v2,40.)*.4*smoothstep(.4,.7,fb(q*2.9+9.))+(fb(q*1.1+3.)-.5)*.55+.12;
    return vec4(mix(hi,lo,clamp(t,0.,1.)),.6);}
  void emit(vec3 c,float h,float ro){gl_FragColor=OUT<.5?vec4(max(c,0.),1.):vec4(clamp(h,0.,1.),clamp(ro,0.,1.),0.,1.);}
  `;
  const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), bakeCam = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), bakeScene = new T.Scene();
  quad.frustumCulled = false; bakeScene.add(quad);
  function bake(body, cols, w, h, old, mode) {
    const out = [0, 1].map((i) => {
      const rt = (old && old[i]) || new T.WebGLRenderTarget(w, h, { generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, anisotropy: ANI, depthBuffer: false, colorSpace: i ? T.NoColorSpace : T.SRGBColorSpace });
      rt.texture.wrapS = rt.texture.wrapT = T.RepeatWrapping;
      const m = new T.ShaderMaterial({ uniforms: { OUT: { value: i }, M: { value: mode || 0 }, C: { value: Array.from({ length: 8 }, (_, k) => new T.Color(cols[k % cols.length])) } }, vertexShader: "varying vec2 vUv;void main(){vUv=uv;gl_Position=vec4(position.xy,0.,1.);}", fragmentShader: GL + body, depthTest: false, depthWrite: false, toneMapped: false });
      quad.material = m; renderer.setRenderTarget(rt); renderer.render(bakeScene, bakeCam); renderer.setRenderTarget(null); m.dispose(); return rt;
    });
    out.map = out[0].texture; out.data = out[1].texture; return out;
  }
  // M: 0 = Holz, 1 = Marmor, 2 = lackiert (ohne Maserung)
  const BOARD = `void main(){vec2 p=(vUv-.5)*8.12,a=abs(p);float m=max(a.x,a.y);
    if(m>4.){float d=m-4.;vec3 c=d<.022?C[6]*.5:C[6];emit(c*(.92+.16*vn(p*vec2(40.,40.))),.5,.5);return;}
    vec2 q=p+4.,id=floor(q),f=fract(q);float dark=1.-mod(id.x+id.y,2.),s=h1(id+3.7);vec3 hi=dark>.5?C[0]:C[2],lo=dark>.5?C[1]:C[3];
    vec4 w=M<.5?veneer((f.yx-.5)+vec2(0.,s*3.),floor(s*97.)+dark*3.,hi,lo,dark>.5?13.:11.,dark>.5?.85:.35,.22):M<1.5?marble(q,floor(s*31.),hi,lo):vec4(mix(hi,lo,.35+.12*fb(q*1.3)),.6);
    w.rgb*=M<.5?.94+.12*h1(id+9.1):1.;float e=min(min(f.x,1.-f.x),min(f.y,1.-f.y)),g=smoothstep(.002,.010,e);
    emit(w.rgb*mix(.5,1.,g),w.a*mix(.4,1.,g),M<.5?.60-w.a*.10:M<1.5?.22:.42);}`;
  const FRAME = `void main(){vec2 p=vec2(vUv.x*10.,vUv.y*1.6);vec4 w=M<.5?veneer(p,5.,C[4],C[5],9.,.8,.012):marble(p,2.,C[4],C[5]);emit(w.rgb,w.a,M<.5?.58-w.a*.1:.2);}`;
  const DESK = `void main(){vec2 p=vUv*vec2(44.,28.);float n=floor(p.y/3.6),v=fract(p.y/3.6);vec4 w=veneer(vec2(p.x*.55,(v-.5)*3.6),n*3.+2.,C[0],C[1],4.2,.9,.05);
    w.rgb*=.9+.2*h1(vec2(n,3.));float e=min(v,1.-v)*3.6,g=smoothstep(.004,.022,e);emit(w.rgb*mix(.35,1.,g),w.a*mix(.2,1.,g),.70-w.a*.12);}`;
  const TABLE = `void main(){WARP=.7;vec2 p=vUv*vec2(44.,28.);float n=floor(p.y/2.9),v=fract(p.y/2.9),s=h1(vec2(n,4.));
    float L=15.,j=p.x+s*L,b=floor(j/L),u=fract(j/L);vec4 w=wood(p,s*6.+b*1.7,C[0],C[1],1.25,1.,.2);
    w.rgb*=.86+.26*h1(vec2(n,b));float e=min(min(v,1.-v)*2.9,min(u,1.-u)*L),g=smoothstep(.006,.035,e);
    emit(w.rgb*mix(.3,1.,g),w.a*mix(.15,1.,g),.66-w.a*.12);}`;
  const PIECE = `void main(){vec4 w=wood(vec2(vUv.y*1.5,vUv.x*2.1),C[7].r*9.,C[0],C[1],2.6,.35,.35);emit(w.rgb,w.a,.5);}`;
  const PLAIN = `void main(){vec4 w=wood(vUv*vec2(9.,4.),6.3,C[0],C[1],1.6,.9,.25);emit(w.rgb,w.a,.62);}`;
  const TILES = `void main(){vec2 p=vUv*8.,id=floor(p),f=fract(p);float d=mod(id.x+id.y,2.),s=h1(id+2.2);vec3 c=mix(C[0],C[1],d);
    c*=.9+.14*s+.12*(fb(p*1.7+s*8.)-.5);float e=min(min(f.x,1.-f.x),min(f.y,1.-f.y)),g=smoothstep(.008,.022,e);
    emit(mix(C[2],c,g),mix(.2,.7,g),mix(.9,.36+.12*s,g));}`;

  // Brett-Skins des Trainers: Rahmen + Feldfarben. board/frame: Art der Oberflaeche, ink = Koordinaten, line = Zierlinie
  const WOODS = {
    nuss: { c: ["#7d5233", "#4a2c1a", "#dcb981", "#b98a52", "#5d3a24", "#341d11", "#e3bd83"], board: 0, frame: "holz", ink: "#e3bd83" },
    chrome: { c: ["#8796a5", "#76869a", "#e9edf1", "#d5dce3", "#ffffff", "#ffffff", "#5d6772"], board: 2, frame: "chrom", ink: "#2a3038" },
    forest: { c: ["#5f7f48", "#3c5730", "#dfe3c0", "#bfca98", "#33422a", "#1a2416", "#cfdcae"], board: 0, frame: "holz", ink: "#dbe8c2" },
    marble: { c: ["#8f8a82", "#5b5751", "#f1eee9", "#a9a49c", "#e9e5df", "#8d8880", "#6f6a63"], board: 1, frame: "marmor", ink: "#4a4641" },
    slate: { c: ["#9a6f4d", "#8f6645", "#ead3ae", "#e0c69d", "#22272e", "#22272e", "#11151a"], board: 2, frame: "schlicht", ink: "#9aa7b6" },
  };
  const phys = (o) => new T.MeshPhysicalMaterial(o), std = (o) => new T.MeshStandardMaterial(o);
  const woodMat = (b, o) => phys(Object.assign({ map: b.map, bumpMap: b.data, bumpScale: 1.1, roughnessMap: b.data, roughness: 0.95, clearcoat: 0.28, clearcoatRoughness: 0.34, envMapIntensity: 0.7 }, o));

  const bk = { board: bake(BOARD, WOODS.nuss.c, 3072, 3072), frame: bake(FRAME, WOODS.nuss.c, 2048, 512) };
  const oak = bake(TABLE, ["#94683f", "#644326"], 3072, 2048), brown = bake(PLAIN, ["#735238", "#463022"], 1024, 512);
  const matBoard = woodMat(bk.board, { bumpScale: 0.8, clearcoat: 0.22 }), matFrame = woodMat(bk.frame, { clearcoat: 0.4, clearcoatRoughness: 0.26 });
  const matOak = woodMat(oak, { clearcoat: 0.14, clearcoatRoughness: 0.5, bumpScale: 2 }), matBrown = woodMat(brown, { clearcoat: 0.1 });
  const matChrome = phys({ color: 0xe4e8ec, metalness: 1, roughness: 0.2, envMapIntensity: 1.5 }), matSlate = std({ color: 0x23282f, roughness: 0.85 });
  const matMarble = phys({ map: bk.frame.map, roughness: 0.24, clearcoat: 0.8, clearcoatRoughness: 0.14, envMapIntensity: 0.8 });

  // ------------------------------------------------------------------ Umgebung
  let homeEnv;
  (function environment() {
    const env = new T.Scene(), room = new T.Mesh(new T.BoxGeometry(24, 14, 24), new T.MeshBasicMaterial({ color: new T.Color(0.17, 0.145, 0.125), side: T.BackSide })); room.position.y = 5; env.add(room);
    const panel = (w, h, x, y, z, rx, ry, c) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(...c), side: T.DoubleSide })); m.position.set(x, y, z); m.rotation.set(rx, ry, 0); env.add(m); };
    panel(8, 4, 0, 11.5, 0, Math.PI / 2, 0, [5, 4.3, 3.4]); panel(4, 6, -11.5, 5, -3, 0, Math.PI / 2, [1.1, 1.5, 2.2]); panel(5, 5, 11.5, 3, -4, 0, -Math.PI / 2, [2.6, 1.4, 0.6]); panel(12, 3, 0, 3.5, 11.5, 0, Math.PI, [0.9, 0.85, 0.8]);
    const pm = new T.PMREMGenerator(renderer); homeEnv = pm.fromScene(env, 0.05).texture; pm.dispose();
  })();

  // --------------------------------------------------------------------- Licht
  const hemi = new T.HemisphereLight(0xffeedd, 0x2c2420, 0.5); lightsG.add(hemi);
  const key = new T.SpotLight(0xffe3bd, 1150, 0, 0.66, 0.85, 2); key.position.set(5.2, 18, 5.6); key.target.position.set(0, 0, -0.5); lightsG.add(key, key.target);
  key.castShadow = true; key.shadow.mapSize.set(2048, 2048); key.shadow.camera.near = 6; key.shadow.camera.far = 46; key.shadow.bias = -0.0004; key.shadow.normalBias = 0.025; key.shadow.radius = 4;
  const fill = new T.DirectionalLight(0xa9c2ff, 0.35); fill.position.set(-8, 7, -4); lightsG.add(fill);

  // --------------------------------------------------------------------- Brett
  const board = new T.Group(); envRoot.add(board);
  const top = new T.Mesh(new T.PlaneGeometry(8.12, 8.12).rotateX(-Math.PI / 2), matBoard); top.receiveShadow = true; board.add(top);
  // Rahmen: Profil (Abstand vom Feldrand, Hoehe) auf Gehrung um das Brett gezogen
  function sweep(profile, a, tint) {
    const pos = [], nor = [], uv = [], idx = [], N = profile.length - 1, n = [], len = [0];
    for (let k = 0; k < N; k++) { const dx = profile[k + 1][0] - profile[k][0], dy = profile[k + 1][1] - profile[k][1], l = Math.hypot(dx, dy); n.push([-dy / l, dx / l]); len.push(len[k] + l); }
    const nAt = (k, j) => { const o = n[j]; if (!o) return n[k]; const d = n[k][0] * o[0] + n[k][1] * o[1]; if (d < 0.55) return n[k]; const x = n[k][0] + o[0], y = n[k][1] + o[1], l = Math.hypot(x, y); return [x / l, y / l]; };
    for (let s = 0; s < 4; s++) {
      const c = Math.cos(s * Math.PI / 2), q = Math.sin(s * Math.PI / 2), rot = (x, z) => [x * c + z * q, -x * q + z * c];
      for (let k = 0; k < N; k++) {
        const o = pos.length / 3;
        for (const [j, nn] of [[k, nAt(k, k - 1)], [k + 1, nAt(k, k + 1)]]) for (const sg of [-1, 1]) {
          const d = a + profile[j][0], [x, z] = rot(sg * d, d), [nx, nz] = rot(0, nn[0]);
          pos.push(x, profile[j][1], z); nor.push(nx, nn[1], nz); uv.push(0.5 + sg * d / 10 + s * 0.31, len[j] / 1.6 + s * 0.23);
        }
        idx.push(o, o + 2, o + 3, o, o + 3, o + 1);
      }
    }
    const g = new T.BufferGeometry(); g.setAttribute("position", new T.Float32BufferAttribute(pos, 3)); g.setAttribute("normal", new T.Float32BufferAttribute(nor, 3)); g.setAttribute("uv", new T.Float32BufferAttribute(uv, 2)); g.setIndex(idx); return g;
  }
  const arc = (cx, cy, r, a0, a1, m) => Array.from({ length: m + 1 }, (_, i) => { const t = lerp(a0, a1, i / m); return [cx + Math.cos(t) * r, cy + Math.sin(t) * r]; });
  const prof = [[0.03, -0.03], [0.03, 0.02], ...arc(0.05, 0.02, 0.02, Math.PI, Math.PI / 2, 4), ...arc(0.60, -0.02, 0.06, Math.PI / 2, 0, 6), [0.66, -0.10], ...arc(0.76, -0.10, 0.10, Math.PI, Math.PI * 1.5, 6), ...arc(0.78, -0.26, 0.06, Math.PI / 2, 0, 5), [0.84, -0.43], ...arc(0.78, -0.43, 0.06, 0, -Math.PI / 2, 4), [0.6, -0.49]];
  const frame = new T.Mesh(sweep(prof, 4), matFrame); frame.castShadow = frame.receiveShadow = true; board.add(frame);
  // Intarsien und Koordinaten im Rahmen
  let drawInlay;
  (function inlay() {
    const S = 2048, U = S / 9.4, cv = document.createElement("canvas"); cv.width = cv.height = S; const c = cv.getContext("2d"), m = S / 2; let Y = "#e3bd83", D = "#3a1f12";
    const sq = (r, w, col) => { c.strokeStyle = col; c.lineWidth = w * U; c.strokeRect(m - r * U, m - r * U, 2 * r * U, 2 * r * U); };
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = ANI;
    drawInlay = (W, flip) => { c.clearRect(0, 0, S, S); Y = W.ink; D = W.c[5];
    sq(4.105, 0.022, Y); sq(4.555, 0.014, Y);
    for (const x of [-1, 1]) for (const y of [-1, 1]) { c.save(); c.translate(m + x * 4.33 * U, m + y * 4.33 * U); c.rotate(Math.PI / 4); for (const [r, col] of [[0.105, Y], [0.066, D], [0.034, Y]]) { c.fillStyle = col; c.fillRect(-r * U, -r * U, 2 * r * U, 2 * r * U); } c.restore(); }
    c.font = "600 " + Math.round(0.25 * U) + "px 'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif"; c.textAlign = "center"; c.textBaseline = "middle";
    const put = (t, x, y) => { c.save(); c.translate(m + x * U, m + y * U); if (flip) c.rotate(Math.PI); c.fillStyle = W.frame === "holz" ? "rgba(0,0,0,.5)" : "rgba(0,0,0,0)"; c.fillText(t, flip ? -1.5 : 1.5, flip ? -2.5 : 2.5); c.fillStyle = Y; c.fillText(t, 0, 0); c.restore(); };
    for (let i = 0; i < 8; i++) { if (flip) { put("abcdefgh"[i], i - 3.5, -4.325); put(String(i + 1), 4.33, 3.5 - i - 0.01); } else { put("abcdefgh"[i], i - 3.5, 4.325); put(String(i + 1), -4.33, 3.5 - i + 0.01); } } t.needsUpdate = true; };
    drawInlay(WOODS.nuss, false);
    const p = new T.Mesh(new T.PlaneGeometry(9.4, 9.4).rotateX(-Math.PI / 2), phys({ map: t, transparent: true, roughness: 0.45, clearcoat: 0.4, clearcoatRoughness: 0.26, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false })); p.position.y = 0.042; p.receiveShadow = true; board.add(p);
  })();

  // ------------------------------------------------------------- Tisch + Dinge
  const shade = (o) => { o.traverse((m) => { if (m.isMesh) m.castShadow = m.receiveShadow = true; }); return o; };
  const lathe = (pts, mat, seg) => new T.Mesh(new T.LatheGeometry(pts.map((p) => new T.Vector2(p[0], p[1])), seg || 48), mat);
  const box = (w, h, d, mat, x, y, z) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x || 0, y || 0, z || 0); return m; };
  function slab(w, d, h, r, mat, bev) {                            // abgerundete Platte, Oberkante y = 0, Textur in Weltmass
    const s = new T.Shape(), x = w / 2 - bev, y = d / 2 - bev; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y);
    const g = new T.ExtrudeGeometry(s, { depth: h - 2 * bev, bevelEnabled: true, bevelSize: bev, bevelThickness: bev, bevelSegments: 5, curveSegments: 10 }); g.rotateX(-Math.PI / 2); g.translate(0, -h + bev, 0);
    const P = g.attributes.position, U = g.attributes.uv; for (let i = 0; i < P.count; i++) U.setXY(i, P.getX(i) / 44 + 0.5, (P.getZ(i) + P.getY(i) * 0.6) / 28 + 0.5); return new T.Mesh(g, mat);
  }
  const ceramic = (c, o) => phys(Object.assign({ color: c, roughness: 0.28, clearcoat: 0.7, clearcoatRoughness: 0.12 }, o)), brass = std({ color: 0xd0a052, metalness: 1, roughness: 0.28 }), dark = std({ color: 0x1b1d21, roughness: 0.6, metalness: 0.3 });
  const things = new T.Group(); things.position.y = TABLE_Y; envRoot.add(things);
  const stripes = (cols, n, rep) => { const cv = document.createElement("canvas"); cv.width = 16; cv.height = 256; const c = cv.getContext("2d"); for (let i = 0; i < n; i++) { c.fillStyle = cols[i % cols.length]; c.fillRect(0, i * 256 / n, 16, 256 / n + 1); } const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; return t; };
  function cup(scale, mat, inside) {
    const g = new T.Group(); g.add(lathe([[0, 0.05], [0.42, 0.05], [0.46, 0], [0.5, 0.03], [0.62, 0.2], [0.74, 0.55], [0.78, 1.02], [0.76, 1.05], [0.73, 1.02], [0.69, 0.55], [0.57, 0.24], [0, 0.16]], mat));
    const h = new T.Mesh(new T.TorusGeometry(0.29, 0.065, 12, 28, Math.PI * 1.25), mat); h.position.set(0.82, 0.56, 0); h.rotation.z = -Math.PI * 0.62; g.add(h);
    const l = new T.Mesh(new T.CircleGeometry(0.725, 40).rotateX(-Math.PI / 2), phys({ color: inside, roughness: 0.12, clearcoat: 1 })); l.position.y = 0.86; g.add(l); g.scale.setScalar(scale); return g;
  }
  const greenCup = () => ceramic(0xffffff, { map: stripes(["#efe9d8", "#5b9a55", "#efe9d8", "#5b9a55", "#efe9d8", "#efe9d8", "#efe9d8"], 7) });
  const mug = cup(1.12, greenCup(), 0x2a130a); mug.position.set(7.45, 0.16, -2.9); mug.rotation.y = -0.5;
  const saucer = lathe([[0, 0.02], [0.7, 0.02], [0.75, 0], [1.35, 0.17], [1.38, 0.2], [1.3, 0.2], [0.75, 0.07], [0, 0.07]], ceramic(0xefe9d8)); saucer.position.set(7.45, 0, -2.9); things.add(shade(mug), shade(saucer));
  // Notationsheft mit Bleistift
  let notesG = null;
  (function notes() {
    const cv = document.createElement("canvas"); cv.width = 700; cv.height = 900; const c = cv.getContext("2d"); c.fillStyle = "#f1e8d2"; c.fillRect(0, 0, 700, 900); c.strokeStyle = "rgba(90,120,150,.35)"; c.lineWidth = 2; for (let y = 150; y < 880; y += 50) { c.beginPath(); c.moveTo(40, y); c.lineTo(660, y); c.stroke(); } c.strokeStyle = "rgba(170,70,60,.5)"; c.beginPath(); c.moveTo(120, 30); c.lineTo(120, 880); c.stroke();
    c.fillStyle = "#2c3442"; c.font = "italic 34px 'Segoe Print','Bradley Hand','Comic Sans MS',cursive"; c.fillText("Partie", 140, 92); "d4 d5|Sf3 Sf6|e3 e6|Ld3 c5|0-0 Sc6|c4 dxc4|Lxc4 cxd4|exd4 Le7|Sc3 0-0".split("|").forEach((m, i) => { c.fillText(i + 1 + ".", 60, 190 + i * 50); const [a, b] = m.split(" "); c.fillText(a, 150, 190 + i * 50); c.fillText(b, 390, 190 + i * 50); });
    const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = ANI; const g = new T.Group(), side = std({ color: 0xe6dcc4, roughness: 0.9 });
    const b = new T.Mesh(new T.BoxGeometry(2.9, 0.16, 3.75), [side, side, std({ map: t, roughness: 0.92 }), side, side, side]); b.position.y = 0.14; g.add(b, box(3, 0.06, 3.86, std({ color: 0x7b2d2b, roughness: 0.7 }), 0, 0.03, 0));
    const pen = new T.Group(), body = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 2.5, 6), phys({ color: 0xd9962c, roughness: 0.4, clearcoat: 0.5 })); const tip = new T.Mesh(new T.ConeGeometry(0.075, 0.28, 6), std({ color: 0xe8c79a })); tip.position.y = 1.39; const gum = new T.Mesh(new T.CylinderGeometry(0.078, 0.078, 0.2, 12), std({ color: 0xc46a62 })); gum.position.y = -1.34; pen.add(body, tip, gum); pen.rotation.z = Math.PI / 2; pen.rotation.y = 0.9; pen.position.set(0.5, 0.3, 0.9); g.add(pen); g.position.set(-7.15, 0, 1.5); g.rotation.y = 0.16; things.add(shade(g)); notesG = g;
  })();
  // geschlagene Figuren neben dem Brett
  // Kerze
  const glow = (() => { const cv = document.createElement("canvas"); cv.width = cv.height = 128; const c = cv.getContext("2d"), g = c.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, "rgba(255,255,255,1)"); g.addColorStop(0.25, "rgba(255,255,255,.55)"); g.addColorStop(1, "rgba(255,255,255,0)"); c.fillStyle = g; c.fillRect(0, 0, 128, 128); return new T.CanvasTexture(cv); })();
  const sprite = (col, sx, sy, op, add) => { const s = new T.Sprite(new T.SpriteMaterial({ map: glow, color: col, transparent: true, opacity: op, depthWrite: false, blending: add === false ? T.NormalBlending : T.AdditiveBlending, toneMapped: add === false })); s.scale.set(sx, sy, 1); return s; };
  const candle = new T.Group(); candle.add(lathe([[0, 0], [0.85, 0], [0.95, 0.12], [0.9, 0.16], [0.5, 0.1], [0.42, 0.14], [0.42, 0.34], [0.36, 0.34], [0, 0.34]], brass), lathe([[0, 0.2], [0.32, 0.2], [0.33, 1.65], [0.28, 1.76], [0.2, 1.7], [0, 1.66]], phys({ color: 0xf3e6c8, roughness: 0.5, emissive: 0xff9a3c, emissiveIntensity: 0.12 })), box(0.03, 0.2, 0.03, dark, 0, 1.76, 0)); shade(candle);
  const flame = [sprite(0xff7a1e, 1.5, 1.9, 0.5), sprite(0xffa53a, 0.42, 0.95, 1), sprite(0xfff0c0, 0.2, 0.5, 1)]; flame.forEach((f, i) => { f.position.y = 2.15 + (i ? 0 : 0.1); candle.add(f); }); candle.position.set(-6.7, 0, -4.8); things.add(candle);
  const candleL = new T.PointLight(0xffa24a, 34, 22, 2); candleL.position.set(-6.7, 1.9 + TABLE_Y + 0.35, -4.8); envRoot.add(candleL);
  const steam = [0, 1, 2, 3].map((i) => { const s = sprite(0xdfe6ee, 0.7, 1.1, 0, false); s.userData.o = i / 4; things.add(s); return s; });



  // ------------------------------------------------------- Fotografierte Raeume
  // Raum = 360-Grad-Foto auf einer Kuppel mit flachem Boden, davor echte Moebel. Alles je Szene nachgeladen.
  const raw = (b) => { const s = atob(b), a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; };
  const ROOM_V = "varying vec3 vP;void main(){vP=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(vP,1.);}";
  const ROOM_F = `precision highp float; varying vec3 vP; uniform sampler2D map; uniform float fl,cy,rad,time,glow,rot; uniform vec4 fire; uniform vec2 res;
  float h1(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y);}
  vec3 tap(vec2 uv){return texture2D(map,uv).rgb;}
  vec3 soft(vec2 uv){vec2 R=res;vec2 p=uv*R-.5,i=floor(p),f=p-i,g=1.-f;vec2 w0=g*g*g/6.,w1=(4.-6.*f*f+3.*f*f*f)/6.,w2=(4.-6.*g*g+3.*g*g*g)/6.,w3=f*f*f/6.,a=w0+w1,b=w2+w3,s=(i-.5+w1/a)/R,t=(i+1.5+w3/b)/R;return (tap(s)*a.x+tap(vec2(t.x,s.y))*b.x)*a.y+(tap(vec2(s.x,t.y))*a.x+tap(t)*b.x)*b.y;}
  void main(){vec3 o=cameraPosition,d=normalize(vP-o),c=vec3(0.,cy,0.),q=o-c;float b=dot(q,d),k=dot(q,q)-rad*rad,t=-b+sqrt(max(b*b-k,0.));
    if(d.y<-1e-4)t=min(t,(fl-o.y)/d.y);vec3 p=normalize(q+d*t);vec2 uv=vec2(atan(p.x,-p.z)/6.2831853+.5+rot,acos(clamp(p.y,-1.,1.))/3.14159265);
    vec2 e=(uv-fire.xy)/max(fire.zw-fire.xy,vec2(1e-5));float inF=step(0.,e.x)*step(e.x,1.)*step(0.,e.y)*step(e.y,1.)*step(1e-4,fire.z),up=inF*(1.-e.y)*smoothstep(0.,.12,e.x)*smoothstep(1.,.88,e.x)*smoothstep(0.,.1,e.y);
    uv+=up*vec2(vn(vec2(e.x*5.,e.y*4.+time*2.6))-.5,(vn(vec2(e.x*6.+9.,e.y*3.+time*3.1))-.5)*1.4)*(fire.zw-fire.xy)*.13;
    vec3 y=pow(soft(uv),vec3(2.2));vec3 x=y/(1.-min(y,vec3(.995)));vec2 g=(uv-(fire.xy+fire.zw)*.5)/max(fire.zw-fire.xy,vec2(1e-5));float near=exp(-dot(g,g)*.35)*step(1e-4,fire.z);
    x*=1.+(glow-.5)*(inF*1.1+(1.-inF)*near*.9);gl_FragColor=vec4(min(x,vec3(60.)),1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
  const ENV_F = "precision highp float; varying vec3 vP; uniform sampler2D map; void main(){vec3 p=normalize(vP);gl_FragColor=vec4(min(texture2D(map,vec2(atan(p.x,-p.z)/6.2831853+.5,acos(clamp(p.y,-1.,1.))/3.14159265)).rgb,vec3(400.)),1.);}";
  const worlds = {}, flameAt = (g, p) => { const f = [sprite(0xff7a1e, 1.5, 1.9, 0.5), sprite(0xffa53a, 0.42, 0.95, 1), sprite(0xfff0c0, 0.2, 0.5, 1)]; f.forEach((s, i) => { s.position.set(p[0], p[1] + (i ? 0 : 0.1), p[2]); s.userData.x = p[0]; g.add(s); }); return f; };
  async function buildWorld(id) {
    const D = await fetch(ctx.url(id + ".json")).then((r) => { if (!r.ok) throw new Error(id + ".json fehlt (HTTP " + r.status + ")"); return r.json(); }), raumig = false, himmel = D.typ === "himmel", g = new T.Group(), L = new T.TextureLoader(), cache = {};
    const tx = (u, srgb, rep) => { const k = u + !!srgb; if (!cache[k]) cache[k] = L.loadAsync(D.files && D.files[u] ? "data:image/jpeg;base64," + D.files[u] : ctx.url(u)).then((t) => { t.flipY = false; if (rep !== false) t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = ANI; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; }); return cache[k]; };
    const mats = {};
    await Promise.all(Object.entries(D.mats).map(async ([n, m]) => { const o = { roughness: m.rough, metalness: m.metal }; if (m.col) o.color = new T.Color().setRGB(...m.col); if (m.diff) o.map = await tx(m.diff, true); if (m.nor) { o.normalMap = await tx(m.nor); o.normalScale = new T.Vector2(1, -1); } if (m.arm) o.aoMap = o.roughnessMap = o.metalnessMap = await tx(m.arm); if (m.glow) { o.emissiveMap = await tx(m.glow, true); o.emissive = new T.Color(0xffffff); o.emissiveIntensity = raumig ? 5 : 1.6; } mats[n] = m.emit ? new T.MeshBasicMaterial({ color: new T.Color().setRGB(...m.emit) }) : std(o); }));
    const matFor = (d) => mats[d.m], chair = new T.Group(); g.add(chair);
    for (const d of D.meshes) { const q = new T.BufferGeometry(); q.setAttribute("position", new T.BufferAttribute(new Float32Array(raw(d.p)), 3)); q.setAttribute("normal", new T.InterleavedBufferAttribute(new T.InterleavedBuffer(new Int8Array(raw(d.n)), 4), 3, 0, true)); q.setAttribute("uv", new T.BufferAttribute(new Float32Array(raw(d.u)), 2)); q.setIndex(new T.BufferAttribute(new (d.big ? Uint32Array : Uint16Array)(raw(d.i)), 1)); if (d.l) q.setAttribute("lm", new T.BufferAttribute(new Float32Array(raw(d.l)), 2)); if (d.a) { q.setAttribute("la", new T.InterleavedBufferAttribute(new T.InterleavedBuffer(new Uint8Array(raw(d.a)), 4), 3, 0, true)); q.setAttribute("lb", new T.InterleavedBufferAttribute(new T.InterleavedBuffer(new Uint8Array(raw(d.b)), 4), 3, 0, true)); }
      const m = new T.Mesh(q, matFor(d)); m.castShadow = m.receiveShadow = true; (/chair/.test(d.m) ? chair : g).add(m); }
    // Raum
    const photo = await tx("raum_" + id + ".jpg", false, false); photo.wrapS = T.RepeatWrapping; photo.generateMipmaps = false; photo.minFilter = T.LinearFilter; const RES = D.res || [2048, 1024];
    const dome = new T.Mesh(new T.SphereGeometry(150, 32, 20), new T.ShaderMaterial({ vertexShader: ROOM_V, fragmentShader: ROOM_F, side: T.BackSide, depthWrite: false, uniforms: { map: { value: photo }, fl: { value: D.fl }, cy: { value: D.cy }, rad: { value: D.rad }, time: { value: 0 }, glow: { value: 0.5 }, rot: { value: 0 }, res: { value: new T.Vector2(...RES) }, fire: { value: new T.Vector4(...(D.fire || [0, 0, 0, 0])) } } })); dome.frustumCulled = false; dome.renderOrder = -10; dome.onBeforeRender = () => {}; g.add(dome);
    // Licht aus dem Raumfoto (volle Helligkeitsspanne)
    const et = new T.DataTexture(new Uint16Array(raw(D.env)), 256, 128, T.RGBAFormat, T.HalfFloatType); et.wrapS = T.RepeatWrapping; et.magFilter = et.minFilter = T.LinearFilter; et.needsUpdate = true;
    const es = new T.Scene(), em = new T.Mesh(new T.SphereGeometry(10, 48, 32), new T.ShaderMaterial({ vertexShader: ROOM_V, fragmentShader: ENV_F, side: T.BackSide, depthWrite: false, toneMapped: false, uniforms: { map: { value: et } } })); es.add(em); const pg = new T.PMREMGenerator(renderer), envT = pg.fromScene(es, 0, 0.1, 100).texture; pg.dispose(); et.dispose();
    // gerechnete weiche Schatten auf Tisch und Boden
    const decals = [], shadow = async (u, size, y, op, ord) => { const m = new T.Mesh(new T.PlaneGeometry(size, size).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0x000000, alphaMap: await tx(u, false, false), transparent: true, opacity: op, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 })), U = m.geometry.attributes.uv; for (let i = 0; i < U.count; i++) U.setY(i, 1 - U.getY(i)); m.position.y = y; m.renderOrder = ord; g.add(m); decals.push(m); };
    await shadow("schatten_" + id + ".jpg", 24, TABLE_Y + 0.006, 0.8, 1); await shadow("boden_" + id + ".jpg", 72, (himmel ? D.fy : D.fl) + 0.03, himmel ? 0.9 : 0.75, himmel ? 0 : -5);
    const W = { D, g, dome, chair, floor: decals[1], env: envT, flames: D.flames.map((p) => flameAt(g, p)), steam: [] };
    if (D.stars) {
      W.sky = new T.Group(); const rs = R(99), rows = [[2600, 1.5, 0.75], [700, 2.3, 1], [110, 5.5, 1]];
      for (const [n, px, op] of rows) { const p = new Float32Array(n * 3), c = new Float32Array(n * 3); for (let i = 0; i < n; i++) { const z = rs() * 2 - 1, a = rs() * TAU, q = Math.sqrt(1 - z * z), b = 0.25 + 0.75 * Math.pow(rs(), 2.5), w = rs(); p.set([Math.cos(a) * q * 140, z * 140, Math.sin(a) * q * 140], i * 3); c.set([b * (w < 0.25 ? 1 : 0.8 + 0.2 * w), b * 0.88, b * (w < 0.25 ? 0.72 : 1)], i * 3); }
        const sg = new T.BufferGeometry(); sg.setAttribute("position", new T.BufferAttribute(p, 3)); sg.setAttribute("color", new T.BufferAttribute(c, 3)); const pt = new T.Points(sg, new T.PointsMaterial({ size: px * Math.min(window.devicePixelRatio || 1, 2), sizeAttenuation: false, map: glow, vertexColors: true, transparent: true, opacity: op, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false })); pt.material.color.setScalar(1.8); pt.frustumCulled = false; pt.renderOrder = -9; W.sky.add(pt); }
      g.add(W.sky);
    }
    if (D.steam) W.steam = [0, 1, 2, 3].map((i) => { const s = sprite(0xdfe6ee, 0.7, 1.1, 0, false); s.userData.o = i / 4; g.add(s); return s; });
    g.visible = false; envRoot.add(g); return (worlds[id] = W);
  }

  // -------------------------------------------------------------------- Zimmer
  const room = new T.Group(); envRoot.add(room);
  const anim = { fire: [], snow: null, clock: null, ghost: null };
  const tex = (w, h, f) => { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; f(cv.getContext("2d"), w, h); const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = ANI; return t; };
  const BACK = -25, SIDE = 31, UP = 25, RAIL = -2.6;
  (function build() {
    // Tisch im Zimmer
    const t = new T.Group(); t.position.y = TABLE_Y; t.add(slab(22, 15.4, 0.75, 1.1, matOak, 0.14)); t.add(box(19.4, 1.3, 12.8, matBrown, 0, -1.35, 0));
    for (const x of [-1, 1]) for (const z of [-1, 1]) { const l = lathe([[0.36, 0], [0.5, 0.15], [0.36, 0.5], [0.42, 1], [0.62, 4], [0.7, 7], [0.5, 7.8], [0.74, 8.2], [0.74, 8.6], [0.56, 8.9], [0.78, 9.2], [0.78, 11.6]], matBrown, 28); l.position.set(x * 8.9, FLOOR_Y - TABLE_Y, z * 5.7); t.add(l); }
    room.add(shade(t));
    // Boden, Teppich
    const ti = bake(TILES, ["#cfc8b1", "#4f8046", "#5d5a4e"], 1024, 1024); ti.map.repeat.set(2, 2); ti.data.repeat.set(2, 2);
    const fl = new T.Mesh(new T.PlaneGeometry(64, 64).rotateX(-Math.PI / 2), phys({ map: ti.map, roughnessMap: ti.data, bumpMap: ti.data, bumpScale: 1.5, roughness: 1, envMapIntensity: 0.35 })); fl.position.set(0, FLOOR_Y, 2); fl.receiveShadow = true; room.add(fl);
    const rug = new T.Mesh(new T.CircleGeometry(16.5, 72).rotateX(-Math.PI / 2), std({ roughness: 1, map: tex(1024, 1024, (c) => { const ring = (r, col) => { c.fillStyle = col; c.beginPath(); c.arc(512, 512, r, 0, TAU); c.fill(); }; ring(512, "#e0c48a"); ring(494, "#7d2f2c"); ring(420, "#e0c48a"); ring(410, "#26384a"); ring(330, "#e0c48a"); ring(322, "#7d2f2c"); c.fillStyle = "#e0c48a"; for (let i = 0; i < 32; i++) { c.save(); c.translate(512, 512); c.rotate(i / 32 * TAU); c.translate(0, -457); c.rotate(Math.PI / 4); c.fillRect(-13, -13, 26, 26); c.restore(); } for (let i = 0; i < 20; i++) { c.save(); c.translate(512, 512); c.rotate(i / 20 * TAU); c.translate(0, -370); c.beginPath(); c.arc(0, 0, 15, 0, TAU); c.fill(); c.restore(); } const r = R(5); for (let i = 0; i < 9000; i++) { c.fillStyle = r() < 0.5 ? "rgba(0,0,0,.10)" : "rgba(255,240,210,.07)"; c.fillRect(r() * 1024, r() * 1024, 3, 6); } }) })); rug.position.set(0, FLOOR_Y + 0.06, -1); rug.receiveShadow = true; room.add(rug);
    // Waende: oben Tapete, unten Vertaefelung
    const paper = tex(512, 512, (c) => { c.fillStyle = "#42597a"; c.fillRect(0, 0, 512, 512); c.fillStyle = "rgba(170,200,235,.13)"; for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) { c.save(); c.translate(64 + x * 128 + (y & 1 ? 64 : 0), 64 + y * 128); c.beginPath(); c.arc(0, -15, 9, 0, TAU); c.fill(); c.beginPath(); c.moveTo(-6, -8); c.lineTo(6, -8); c.lineTo(12, 18); c.lineTo(17, 24); c.lineTo(-17, 24); c.lineTo(-12, 18); c.fill(); c.restore(); } }); paper.wrapS = paper.wrapT = T.RepeatWrapping;
    const wall = (w, x, z, ry) => { const g = new T.Group(); const pt = paper.clone(); pt.needsUpdate = true; pt.repeat.set(w / 9, (UP - RAIL) / 9);
      const a = new T.Mesh(new T.PlaneGeometry(w, UP - RAIL), std({ map: pt, roughness: 0.95 })); a.position.y = (UP + RAIL) / 2; a.receiveShadow = true; g.add(a);
      const h = RAIL - FLOOR_Y, b = new T.Mesh(new T.PlaneGeometry(w, h), matBrown); b.position.y = FLOOR_Y + h / 2; b.receiveShadow = true; g.add(b, box(w, 0.7, 0.7, matBrown, 0, RAIL, 0.3), box(w, 1.5, 0.5, matBrown, 0, FLOOR_Y + 0.75, 0.2));
      const n = Math.round(w / 5.2); for (let i = 0; i < n; i++) { const X = -w / 2 + (i + 0.5) * w / n, pw = w / n - 1.2; g.add(box(pw, 0.22, 0.3, matBrown, X, RAIL - 1.5, 0.12), box(pw, 0.22, 0.3, matBrown, X, FLOOR_Y + 2.6, 0.12), box(0.22, h - 4, 0.3, matBrown, X - pw / 2, FLOOR_Y + h / 2 + 0.55, 0.12), box(0.22, h - 4, 0.3, matBrown, X + pw / 2, FLOOR_Y + h / 2 + 0.55, 0.12)); }
      g.position.set(x, 0, z); g.rotation.y = ry; room.add(g); return g; };
    wall(64, 0, BACK, 0); wall(64, -SIDE, 4, Math.PI / 2); wall(64, SIDE, 4, -Math.PI / 2);
    // Bogenfenster mit Nachthimmel
    const win = new T.Group(), ww = 4.6, wh = 8; const arch = (p, r, y0) => { p.moveTo(-r, y0); p.lineTo(-r, wh); p.absarc(0, wh, r, Math.PI, 0, true); p.lineTo(r, y0); p.lineTo(-r, y0); };
    const sky = tex(512, 768, (c) => { const g = c.createLinearGradient(0, 0, 0, 768); g.addColorStop(0, "#1a2348"); g.addColorStop(0.6, "#3c4a7c"); g.addColorStop(1, "#6d76a6"); c.fillStyle = g; c.fillRect(0, 0, 512, 768); const r = R(9); for (let i = 0; i < 70; i++) { c.fillStyle = "rgba(255,250,235," + (0.3 + r() * 0.7) + ")"; c.beginPath(); c.arc(r() * 512, r() * 470, 0.8 + r() * 1.9, 0, TAU); c.fill(); } c.save(); c.shadowColor = "#ffe9b8"; c.shadowBlur = 50; c.fillStyle = "#ffe6ae"; c.beginPath(); c.arc(330, 190, 62, 0, TAU); c.fill(); c.restore(); c.fillStyle = "#222c55"; c.beginPath(); c.arc(305, 172, 54, 0, TAU); c.fill(); c.fillStyle = "#aeb6d6"; c.beginPath(); c.moveTo(0, 620); c.quadraticCurveTo(130, 500, 280, 610); c.quadraticCurveTo(400, 540, 512, 620); c.lineTo(512, 768); c.lineTo(0, 768); c.fill(); c.fillStyle = "#e4e8f5"; c.beginPath(); c.moveTo(0, 690); c.quadraticCurveTo(260, 590, 512, 700); c.lineTo(512, 768); c.lineTo(0, 768); c.fill(); });
    const gs = new T.Shape(); arch(gs, ww, 0); const gg = new T.ShapeGeometry(gs, 24), gp = gg.attributes.position, gu = gg.attributes.uv; for (let i = 0; i < gp.count; i++) gu.setXY(i, (gp.getX(i) + ww) / (2 * ww), gp.getY(i) / (wh + ww)); const glass = new T.Mesh(gg, new T.MeshBasicMaterial({ map: sky, toneMapped: false, color: 0xd8d8e6 })); glass.position.z = 0.06; win.add(glass);
    const fs = new T.Shape(); arch(fs, ww + 0.75, -0.75); const hole = new T.Path(); arch(hole, ww, 0); fs.holes.push(hole); const frameW = new T.Mesh(new T.ExtrudeGeometry(fs, { depth: 0.7, bevelEnabled: true, bevelSize: 0.08, bevelThickness: 0.08, bevelSegments: 2, curveSegments: 24 }), std({ color: 0x9a6636, roughness: 0.6 })); win.add(frameW, box(0.45, wh + ww, 0.4, frameW.material, 0, (wh + ww) / 2, 0.3), box(2 * ww, 0.45, 0.4, frameW.material, 0, 4.9, 0.3), box(2 * ww + 2.6, 0.5, 1.8, frameW.material, 0, -0.95, 0.7)); win.position.set(-19.5, 0.6, BACK + 0.05); room.add(shade(win));
    const sn = new Float32Array(90 * 3), r0 = R(31); for (let i = 0; i < 90; i++) { sn[i * 3] = (r0() - 0.5) * 8.6; sn[i * 3 + 1] = r0() * 11; sn[i * 3 + 2] = 0.12 + r0() * 0.1; } const sg = new T.BufferGeometry(); sg.setAttribute("position", new T.BufferAttribute(sn, 3)); anim.snow = new T.Points(sg, new T.PointsMaterial({ color: 0xffffff, size: 0.2, map: glow, transparent: true, depthWrite: false, opacity: 0.9 })); win.add(anim.snow);
    // Poster mit Stellungen
    const poster = (bg, title, fen, arrows, x, y, rz) => { const t = tex(660, 860, (c) => { c.fillStyle = bg; c.fillRect(0, 0, 660, 860); const n = 72, X = 42, Y = 44; for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) { c.fillStyle = (r + f) & 1 ? "#b1835c" : "#ecd9b4"; c.fillRect(X + f * n, Y + r * n, n, n); } c.textAlign = "center"; c.textBaseline = "middle"; c.font = "62px 'Segoe UI Symbol','DejaVu Sans',serif"; fen.split("/").forEach((row, r) => { let f = 0; for (const ch of row) { if (ch > "0" && ch < "9") { f += +ch; continue; } c.fillStyle = ch < "a" ? "#fffdf5" : "#23262c"; c.strokeStyle = ch < "a" ? "#23262c" : "#23262c"; c.lineWidth = 3; const g = { k: "\u265A", q: "\u265B", r: "\u265C", b: "\u265D", n: "\u265E", p: "\u265F" }[ch.toLowerCase()] + "\uFE0E"; c.strokeText(g, X + (f + 0.5) * n, Y + (r + 0.54) * n); c.fillText(g, X + (f + 0.5) * n, Y + (r + 0.54) * n); f++; } }); c.strokeStyle = "rgba(90,165,80,.85)"; c.fillStyle = c.strokeStyle; c.lineWidth = 11; for (const [a, b] of arrows) { const p = (k) => [X + ("abcdefgh".indexOf(k[0]) + 0.5) * n, Y + (8.5 - k[1]) * n], A = p(a), B = p(b), w = Math.atan2(B[1] - A[1], B[0] - A[0]); c.beginPath(); c.moveTo(...A); c.lineTo(B[0] - Math.cos(w) * 20, B[1] - Math.sin(w) * 20); c.stroke(); c.beginPath(); c.moveTo(...B); c.lineTo(B[0] - Math.cos(w - 0.5) * 36, B[1] - Math.sin(w - 0.5) * 36); c.lineTo(B[0] - Math.cos(w + 0.5) * 36, B[1] - Math.sin(w + 0.5) * 36); c.fill(); } c.fillStyle = "#f6ecd2"; c.font = "700 60px 'Space Grotesk',system-ui,sans-serif"; c.fillText(title, 330, 735); c.fillRect(250, 792, 160, 6); });
      const m = new T.Mesh(new T.PlaneGeometry(7.6, 9.9), std({ map: t, roughness: 0.85 })); m.position.set(x, y, BACK + 0.1); m.rotation.z = rz; m.receiveShadow = true; room.add(m); for (const s of [-1, 1]) { const tp = new T.Mesh(new T.PlaneGeometry(1.9, 0.7), std({ color: 0xe8dcae, transparent: true, opacity: 0.85 })); tp.position.set(x + s * 3.7, y + 4.8, BACK + 0.14); tp.rotation.z = -s * 0.75; room.add(tp); } };
    poster("#2f5f4a", "Turm im Kreis", "3r2k1/5ppp/8/8/1R6/8/5PPP/6K1", [["b4", "b8"], ["b8", "d8"]], -8.4, 9.2, 0.02); poster("#8c3734", "Familiengabel", "r3k2r/ppp2ppp/8/3N4/8/8/PPP2PPP/4K3", [["d5", "c7"], ["c7", "a8"], ["c7", "e8"]], 0.6, 9.5, -0.025);
    // Uhr (echte Zeit)
    const ck = new T.Group(), face = new T.Mesh(new T.CircleGeometry(1.95, 48), std({ roughness: 0.5, map: tex(512, 512, (c) => { c.fillStyle = "#f3ecd8"; c.fillRect(0, 0, 512, 512); c.fillStyle = "#2a2f38"; for (let i = 0; i < 12; i++) { c.save(); c.translate(256, 256); c.rotate(i / 12 * TAU); c.fillRect(-7, -232, 14, i % 3 ? 34 : 56); c.restore(); } }) })); face.position.z = 0.2; const rim = new T.Mesh(new T.TorusGeometry(2.05, 0.26, 16, 56), std({ color: 0xa8733c, roughness: 0.45 })); rim.position.z = 0.2; const hand = (l, w, col) => { const g = new T.Group(); g.add(box(w, l, 0.05, std({ color: col }), 0, l / 2 - 0.15, 0)); g.position.z = 0.3; ck.add(g); return g; };
    ck.add(face, rim); anim.clock = [hand(1.05, 0.17, 0x22262d), hand(1.55, 0.12, 0x22262d), hand(1.6, 0.05, 0xb8433a)]; ck.position.set(8.2, 13.2, BACK + 0.1); room.add(ck);
    // Regal mit Buechern und Springer
    const sh = new T.Group(); sh.add(box(13, 0.5, 2.6, matBrown, 0, 0, 1.3), box(0.5, 1.6, 1.8, matBrown, -5, -1, 0.95), box(0.5, 1.6, 1.8, matBrown, 5, -1, 0.95)); const rb = R(77); let bx = -6; const bc = [0x5f8a55, 0xb65a4a, 0x4a6d92, 0xd6a24a, 0x6b5a8c, 0x3f7d7a, 0xa8483f]; for (let i = 0; i < 13; i++) { if (i === 7) { bx += 2.9; continue; } const w = 0.48 + rb() * 0.3, h = 2.9 + rb() * 1.1; const b = box(w, h, 1.9, std({ color: bc[i % 7], roughness: 0.7 }), bx + w / 2, 0.25 + h / 2, 1.2); if (i === 6) { b.rotation.z = -0.13; b.position.x += 0.18; } sh.add(b, box(w + 0.01, 0.12, 1.92, std({ color: 0xe9d9ad }), bx + w / 2, 0.25 + h * 0.8, 1.2)); bx += w + 0.03; } const kn = ctx.createPiece("knight", "white"); kn.scale.setScalar(3); kn.position.set(-0.25, 0.25, 1.3); kn.rotation.y = 0.3; sh.add(kn); sh.position.set(20, 9.2, BACK); room.add(shade(sh));
    // Kamin
    const fp = new T.Group(), brick = std({ roughness: 0.95, map: tex(512, 512, (c) => { c.fillStyle = "#4a3a34"; c.fillRect(0, 0, 512, 512); const r = R(4); for (let y = 0; y < 10; y++) for (let x = -1; x < 6; x++) { const v = r(); c.fillStyle = "rgb(" + (122 + v * 40 | 0) + "," + (66 + v * 24 | 0) + "," + (50 + v * 18 | 0) + ")"; c.fillRect(x * 102 + (y & 1 ? 51 : 0) + 4, y * 51.2 + 4, 94, 43); } }) });
    fp.add(box(2.6, 9.4, 3, brick, -4.4, 4.7, 1.5), box(2.6, 9.4, 3, brick, 4.4, 4.7, 1.5), box(11.4, 2.6, 3, brick, 0, 9.4, 1.5), box(6.4, 8.2, 0.3, std({ color: 0x14100e, roughness: 1 }), 0, 4.1, 0.2), box(13, 0.8, 4, matBrown, 0, 11.1, 1.9), box(12.6, 0.5, 5.4, std({ color: 0x55504a, roughness: 0.9 }), 0, 0.25, 2.6));
    for (const [x, y, a] of [[-0.9, 0.95, 0.25], [0.9, 0.95, -0.25], [0, 1.6, 0.05]]) { const l = new T.Mesh(new T.CylinderGeometry(0.42, 0.46, 4, 12), std({ color: 0x4a2c18, roughness: 1, emissive: 0xff4a0a, emissiveIntensity: 0.22 })); l.rotation.set(0, a, Math.PI / 2 + a * 0.3); l.position.set(x, y, 1.7); fp.add(l); }
    for (let i = 0; i < 16; i++) { const s = sprite(i % 3 ? 0xff7a1c : 0xffc355, 1, 1, 0); s.userData.o = i / 16; s.userData.x = (R(i * 91 + 7)() - 0.5) * 3.2; anim.fire.push(s); fp.add(s); } const gl = sprite(0xff6a1a, 11, 9, 0.28); gl.position.set(0, 3.2, 3.2); fp.add(gl); anim.glow = gl;
    for (const [rl, cl, x] of [["rook", "black", -4.6], ["king", "white", 4.4]]) { const p = ctx.createPiece(rl, cl); p.scale.setScalar(2.1); p.position.set(x, 11.5, 2); fp.add(p); } shade(fp); fp.position.set(-SIDE, FLOOR_Y, -4); fp.rotation.y = Math.PI / 2; room.add(fp);
    anim.fireL = new T.PointLight(0xff9048, 600, 70, 1.9); anim.fireL.position.set(-SIDE + 6, FLOOR_Y + 4.5, -4); room.add(anim.fireL);
    // Sessel
    const red = std({ color: 0xa03a38, roughness: 0.95 }), red2 = std({ color: 0xb8514b, roughness: 0.95 }), soft = (w, h, d, r, m) => { const s = new T.Shape(), x = w / 2 - r, y = h / 2 - r; s.absarc(x, y, r, 0, Math.PI / 2); s.absarc(-x, y, r, Math.PI / 2, Math.PI); s.absarc(-x, -y, r, Math.PI, Math.PI * 1.5); s.absarc(x, -y, r, Math.PI * 1.5, TAU); const b = Math.min(0.45, d / 3), g = new T.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b * 0.8, bevelThickness: b, bevelSegments: 5, curveSegments: 10 }); g.translate(0, 0, -d / 2 + b); return new T.Mesh(g, m); };
    const ch = new T.Group(), put = (m, x, y, z, rx) => { m.position.set(x, y, z); if (rx) m.rotation.x = rx; ch.add(m); return m; }; put(soft(9, 13.5, 1.9, 2.6, red), 0, 8.6, -3.2, -0.1); put(soft(6.6, 9.4, 0.9, 1.6, red2), 0, 9.2, -2.15, -0.1); put(soft(8.4, 2.4, 7, 0.7, red), 0, 3, 0); put(soft(6.8, 1.5, 6.4, 0.6, red2), 0, 4.7, 0.5); for (const s of [-1, 1]) { put(soft(1.9, 5.6, 7.4, 0.9, red), s * 4.5, 4.7, 0.2); for (const z of [-2.6, 2.8]) put(new T.Mesh(new T.CylinderGeometry(0.35, 0.22, 1.9, 12), matBrown), s * 3.8, 0.95, z); } ch.position.set(0, FLOOR_Y, -16.2); ch.scale.setScalar(1.06); room.add(shade(ch));
    // Teetisch mit Kanne
    const tt = new T.Group(); tt.add(lathe([[0, 8.2], [3.6, 8.2], [3.75, 8.35], [3.6, 8.5], [0, 8.5]], matBrown), lathe([[0.3, 0.6], [0.5, 1.4], [0.32, 3], [0.55, 5.5], [0.32, 7], [0.7, 8.2]], matBrown, 24)); for (let i = 0; i < 3; i++) { const l = box(3.4, 0.45, 0.5, matBrown, 1.5, 0.7, 0); const g = new T.Group(); l.rotation.z = -0.3; g.add(l); g.rotation.y = i / 3 * TAU; tt.add(g); }
    const teal = ceramic(0x5a8f93), pot = new T.Group(); pot.add(lathe([[0, 0], [0.9, 0], [1.35, 0.5], [1.5, 1.1], [1.2, 1.75], [0.7, 2], [0.72, 2.08], [0.35, 2.25], [0, 2.3]], teal)); const kb = new T.Mesh(new T.SphereGeometry(0.2, 16, 12), brass); kb.position.y = 2.42; const hd = new T.Mesh(new T.TorusGeometry(0.62, 0.13, 10, 24, Math.PI * 1.15), teal); hd.position.set(-1.45, 1.15, 0); hd.rotation.z = Math.PI * 0.42; const sp = new T.Mesh(new T.CylinderGeometry(0.13, 0.28, 1.35, 12), teal); sp.position.set(1.65, 1.35, 0); sp.rotation.z = -0.85; pot.add(kb, hd, sp); pot.position.set(-0.9, 8.5, 0); const c2 = cup(0.85, greenCup(), 0x7a3f16); c2.position.set(1.7, 8.5, 0.7); tt.add(pot, c2); tt.position.set(13.2, FLOOR_Y, -13.5); room.add(shade(tt));
    // grosser Bauer auf dem Boden
    const bp = ctx.createPiece("pawn", "black"); bp.scale.setScalar(6.2); bp.position.set(19.5, FLOOR_Y, -4); room.add(bp);
    const moon = new T.DirectionalLight(0x9db4ff, 0.5); moon.position.set(6, 12, 20); room.add(moon);
  })();

  // --------------------------------------------------------------------- Geist
  const ghost = new T.Group(), GY = FLOOR_Y + 6.0; room.add(ghost);
  (function () {
    const pts = []; for (let i = 0; i <= 16; i++) { const a = i / 16 * Math.PI / 2; pts.push([Math.sin(a) * 2.35, 8.1 + Math.cos(a) * 2.5]); } for (let i = 1; i <= 22; i++) { const t = i / 22; pts.push([2.35 + t * 0.95 + Math.sin(t * Math.PI) * 0.12, 8.1 * (1 - t)]); }
    const g = new T.LatheGeometry(pts.map((p) => new T.Vector2(Math.max(p[0], 0.0001), p[1])).reverse(), 72), P = g.attributes.position;
    for (let i = 0; i < P.count; i++) { const x = P.getX(i), y = P.getY(i), z = P.getZ(i), a = Math.atan2(x, z), w = Math.pow(clamp(1 - y / 7.5, 0, 1), 1.6), k = 1 + w * 0.085 * Math.cos(a * 7 + 0.6); P.setX(i, x * k); P.setZ(i, z * k * 0.94); if (y < 0.5) P.setY(i, y + (1 - y / 0.5) * (0.42 * Math.cos(a * 7 + 0.6) + 0.15 * Math.sin(a * 3))); } g.computeVertexNormals();
    const sheet = phys({ color: 0xf6f1e4, roughness: 0.85, sheen: 0.6, sheenColor: new T.Color(0xbfd0ff), sheenRoughness: 0.5, side: T.DoubleSide, emissive: 0x9fb4d8, emissiveIntensity: 0.07 }); const b = new T.Mesh(g, sheet); ghost.add(b);
    const ink = phys({ color: 0x08090b, roughness: 0.2, clearcoat: 1 }), eyes = new T.Group(), surf = (x, y) => { const r = y > 8.1 ? 2.35 * Math.sqrt(Math.max(0, 1 - ((y - 8.1) / 2.5) ** 2)) : 2.35 + (1 - y / 8.1) * 0.95; return Math.sqrt(Math.max(0, r * r - x * x)) * 0.94; };
    anim.eyes = [-0.62, 0.62].map((x) => { const e = new T.Group(), m = new T.Mesh(new T.SphereGeometry(0.24, 24, 18), ink); m.scale.set(1, 1.85, 0.45); const d = new T.Mesh(new T.SphereGeometry(0.055, 10, 8), new T.MeshBasicMaterial({ color: 0xffffff })); d.position.set(0.07, 0.2, 0.1); e.add(m, d); e.position.set(x, 8, surf(x, 8) + 0.01); eyes.add(e); const bl = sprite(0xe89a86, 0.95, 0.5, 0.5, false); bl.position.set(x * 1.95, 7.35, surf(x * 1.95, 7.35) + 0.1); eyes.add(bl); return e; }); ghost.add(eyes); anim.face = eyes;
    anim.arms = [-1, 1].map((s) => { const a = new T.Mesh(new T.SphereGeometry(0.55, 20, 16), sheet); a.scale.set(0.8, 0.72, 1.75); a.position.set(s * 1.75, 5.6, 2.5); a.rotation.y = -s * 0.4; ghost.add(a); return a; }); shade(ghost); anim.face.traverse((m) => { m.castShadow = false; });
    ghost.scale.setScalar(0.94); ghost.position.set(0, GY, -14.6); anim.ghost = ghost;
    // Sense lehnt am Sessel
    const sc = new T.Group(), stick = new T.CatmullRomCurve3([[0, 0, 0], [0.5, 5, 0], [-0.2, 11, 0], [0.4, 17, 0]].map((p) => new T.Vector3(...p))); sc.add(new T.Mesh(new T.TubeGeometry(stick, 40, 0.2, 10), phys({ color: 0x17130f, roughness: 0.5 })));
    const bl = new T.Shape(); bl.moveTo(0.4, 17.3); bl.bezierCurveTo(-3, 19, -7.5, 18.2, -10.5, 13.4); bl.bezierCurveTo(-7, 16.4, -3, 16.7, 0.4, 15.9); sc.add(new T.Mesh(new T.ExtrudeGeometry(bl, { depth: 0.1, bevelEnabled: true, bevelSize: 0.07, bevelThickness: 0.06, bevelSegments: 2, curveSegments: 30 }), std({ color: 0x9aa1a8, metalness: 0.9, roughness: 0.32 }))); sc.position.set(7.2, FLOOR_Y, -17.4); sc.rotation.set(-0.14, -0.35, -0.05); room.add(shade(sc));
  })();

  // ======================================================== Trainer-Anbindung
  const TABLE_TOP = TABLE_Y;
  const SERIF = "'Palatino Linotype','Book Antiqua',Palatino,Georgia,serif";
  const canvasT = (w, h) => { const cv = document.createElement("canvas"); cv.width = w; cv.height = h; const t = new T.CanvasTexture(cv); t.colorSpace = T.SRGBColorSpace; t.anisotropy = ANI; return [t, cv.getContext("2d")]; };

  // ---------------------------------------------------------- Brett-Skins
  // Stil des Trainers -> Skin der Vorschau. Weichen die Feldfarben vom Vorschlag des Stils ab
  // (oder Stil "Schlicht"), werden die Felder aus den Feldfarben des Nutzers abgeleitet.
  const SKIN = { wood: "nuss", chrome: "chrome", forest: "forest", marble: "marble", slate: "slate" };
  const SUGGEST = { wood: ["#f0d9b5", "#b58863"], chrome: ["#e2e7ec", "#8796a5"], forest: ["#dfe8cc", "#6e8f55"], marble: ["#efece7", "#a9a49c"] };
  const shadeHex = (h, k) => { const c = new T.Color(h); c.multiplyScalar(k); return "#" + c.getHexString(); };
  let skinKey = "", flipNow = false;
  function applySkin(style, cols, flip) {
    const W0 = WOODS[SKIN[style] || "nuss"], s = SUGGEST[style], own = cols && cols.light && cols.dark && (!s || s[0].toLowerCase() !== String(cols.light).toLowerCase() || s[1].toLowerCase() !== String(cols.dark).toLowerCase());
    const W = Object.assign({}, W0, { c: W0.c.slice() });
    if (own) { W.c[0] = cols.dark; W.c[1] = shadeHex(cols.dark, 0.74); W.c[2] = cols.light; W.c[3] = shadeHex(cols.light, 0.87); }
    bake(BOARD, W.c, 0, 0, bk.board, W.board); bake(FRAME, W.c, 0, 0, bk.frame, W.frame === "marmor" ? 1 : 0);
    frame.material = { holz: matFrame, chrom: matChrome, marmor: matMarble, schlicht: matSlate }[W.frame];
    matBoard.bumpScale = W.board ? 0.3 : 0.8; matBoard.clearcoat = W.board === 1 ? 0.7 : 0.22; drawInlay(W, flip);
  }

  // ------------------------------------------- geschlagene Figuren neben dem Brett
  // Links (aus Sicht von Weiss) stehen die weissen, rechts die schwarzen. Bei gedrehtem Brett dreht alles mit.
  const takenG = new T.Group(); takenG.position.y = TABLE_TOP; envRoot.add(takenG);
  const SLOTS = (() => { const L = [], Rt = []; for (const z of [-3.5, -2.7, -1.9, -1.1, -4.3]) for (const x of [-6.1, -6.85, -7.6]) L.push([x, z]); for (const [x, z] of L) Rt.push([-x, -z]); return { white: L, black: Rt }; })();
  const START = { queen: 1, rook: 2, bishop: 2, knight: 2, pawn: 8 }, ORDER = ["queen", "rook", "bishop", "knight", "pawn"];
  let takenSig = "", takenSet = "", drops = [];
  function syncTaken(st, now) {
    const pieces = st && st.pieces; if (!pieces) return;
    const cnt = { white: {}, black: {} };
    for (const p of pieces.values()) cnt[p.color][p.role] = (cnt[p.color][p.role] || 0) + 1;
    const lost = {};
    for (const c of ["white", "black"]) {
      const k = cnt[c], promo = Math.max(0, (k.queen || 0) - 1) + Math.max(0, (k.rook || 0) - 2) + Math.max(0, (k.bishop || 0) - 2) + Math.max(0, (k.knight || 0) - 2);
      lost[c] = [];
      for (const r of ORDER) { let n = START[r] - (k[r] || 0); if (r === "pawn") n -= promo; for (let i = 0; i < n; i++) lost[c].push(r); }
    }
    const sig = lost.white.join() + "|" + lost.black.join(), set = ctx.setId ? String(ctx.setId()) : "";
    if (sig === takenSig && set === takenSet) return;
    const grew = takenSet === set && takenSig !== "" ? takenSig.split("|").map((x) => (x ? x.split(",").length : 0)) : [99, 99];
    takenSig = sig; takenSet = set;
    takenG.clear(); drops = [];
    ["white", "black"].forEach((c, ci) => lost[c].forEach((r, i) => {
      const s = SLOTS[c][i] || SLOTS[c][SLOTS[c].length - 1]; let g;
      try { g = ctx.createPiece(r, c); } catch (e) { return; }
      g.position.set(s[0], 0, s[1]); g.rotation.y = (i * 1.7 + ci) % TAU;
      g.traverse((m) => { if (m.isMesh) { m.castShadow = true; m.receiveShadow = true; } });
      takenG.add(g); if (i >= grew[ci]) drops.push({ g, t0: now });
    }));
  }

  // ------------------------------------------------------------ Pult mit Zuegen
  const extras = new T.Group(); extras.position.y = TABLE_TOP; envRoot.add(extras);
  const [sheetT, sc] = canvasT(640, 704), RH = 66, VIS = 8, Y0 = 150, view = { top: 0, goal: 0, follow: true };
  let rows = [], head = { left: "Z Ü G E", right: "" }, cur = -1, sepAt = -1, startNo = 1, blackFirst = false;
  const nRows = () => Math.max(1, Math.ceil((rows.length + (blackFirst ? 1 : 0)) / 2));
  const maxTop = () => Math.max(0, nRows() - VIS + 0.35);
  function drawSheet() {
    const c = sc, top = view.top;
    c.fillStyle = "#f6f1e4"; c.fillRect(0, 0, 640, 704); c.strokeStyle = "#cdbf9f"; c.lineWidth = 3; c.strokeRect(20, 20, 600, 664);
    c.textBaseline = "middle"; c.textAlign = "left"; c.fillStyle = "#6f644e"; c.font = "700 30px " + SERIF; c.fillText(head.left, 46, 62);
    c.textAlign = "right"; c.fillStyle = head.ok ? "#2f7a3d" : head.bad ? "#9a3b2e" : "#6f644e"; c.fillText(head.right, 594, 62);
    c.textAlign = "left"; c.fillStyle = "#bfb08c"; c.fillRect(46, 92, 548, 3);
    c.save(); c.beginPath(); c.rect(24, 104, 592, 576); c.clip();
    const off = blackFirst ? 1 : 0, sepRow = sepAt >= 0 ? (sepAt + off) >> 1 : -1, sepCol = sepAt >= 0 ? (sepAt + off) & 1 : 0;
    const first = Math.max(0, Math.floor(top) - 1), last = Math.min(nRows(), Math.ceil(top) + VIS + 1);
    for (let row = first; row < last; row++) {
      const gap = sepRow >= 0 && (row > sepRow || (row === sepRow && sepCol === 0)) ? 22 : 0, y = Y0 + (row - top) * RH + gap;
      if (row && !(row === sepRow && sepCol === 0)) { c.fillStyle = "#e9e0cb"; c.fillRect(46, y - RH / 2 - 1 - (row === sepRow + 1 && sepCol === 1 ? 22 : 0), 548, 2); }
      if (sepRow >= 0 && ((row === sepRow && sepCol === 0) || (row === sepRow + 1 && sepCol === 1))) {
        const ly = y - RH / 2 - 11; c.fillStyle = "#c9a55a"; c.fillRect(46, ly - 1, 548, 3); c.font = "700 19px " + SERIF;
        const w = c.measureText("A U F G A B E").width; c.fillStyle = "#f6f1e4"; c.fillRect(320 - w / 2 - 12, ly - 12, w + 24, 24); c.fillStyle = "#a8873f"; c.textAlign = "center"; c.fillText("A U F G A B E", 320, ly + 1); c.textAlign = "left";
      }
      c.fillStyle = "#a2967c"; c.font = "600 32px " + SERIF; c.fillText(startNo + row + ".", 40, y + 2);
      for (let col = 0; col < 2; col++) {
        const i = row * 2 + col - off; if (i < 0) { if (row === 0) { c.fillStyle = "#b5aa92"; c.font = "500 46px " + SERIF; c.fillText("…", 128, y); } continue; }
        if (i >= rows.length) break;
        const e = rows[i], x = col ? 362 : 128, now = i === cur;
        if (now) { c.fillStyle = "#e6d19b"; c.beginPath(); c.roundRect(x - 14, y - 29, 212, 58, 12); c.fill(); }
        c.fillStyle = now ? "#17120b" : e.k === "own" ? "#2f5f8f" : e.k === "puz" ? "#2b241a" : "#6d634f";
        c.font = (e.k === "own" ? "italic " : "") + (now || e.k === "puz" ? "700 " : "500 ") + "46px " + SERIF; c.fillText(e.s, x, y + 3);
      }
    }
    c.restore();
    const R = nRows(); if (R > VIS) { const h = 560 * VIS / R, y = 110 + (560 - h) * (top / Math.max(1e-6, maxTop())); c.fillStyle = "#e4dbc6"; c.fillRect(604, 110, 6, 560); c.fillStyle = "#b8a782"; c.beginPath(); c.roundRect(602, Math.min(670 - h, y), 10, h, 5); c.fill(); }
    sheetT.needsUpdate = true;
  }
  const follow = () => { view.follow = true; view.goal = Math.max(0, Math.min(maxTop(), ((Math.max(0, cur) + (blackFirst ? 1 : 0)) >> 1) - VIS + 2)); };
  let cardM = null; const pultG = new T.Group(); extras.add(pultG);
  (function stand() {
    const g = pultG, th = 0.72, n = [0, Math.sin(th), Math.cos(th)], cy = 0.14 + 1.485 * Math.cos(th), cz = 0.55 - 1.485 * Math.sin(th);
    const card = cardM = new T.Mesh(new T.PlaneGeometry(2.7, 2.97), std({ map: sheetT, roughness: 1, color: 0xd6d6d6, envMapIntensity: 0.35 })); card.rotation.x = -th; card.position.set(0, cy, cz); card.receiveShadow = true;
    const back = box(2.98, 3.22, 0.16, matFrame, 0, cy - n[1] * 0.09, cz - n[2] * 0.09); back.rotation.x = -th;
    const lip = box(2.98, 0.24, 0.3, matFrame, 0, 0.12, 0.7), strut = box(1.5, 2.15, 0.16, matFrame, 0, 1.0, -1.62); strut.rotation.x = 0.3;
    g.add(card, back, lip, strut, box(2.98, 0.05, 0.06, brass, 0, 0.26, 0.82)); g.traverse((m) => { if (m.isMesh && m !== card) m.castShadow = m.receiveShadow = true; }); g.position.set(-7.05, 0, 1.6); g.rotation.y = 0.24;
  })();
  drawSheet();
  const rc = new T.Raycaster(), ndc = new T.Vector2(); let lastCam = null;
  ctx.canvas.addEventListener("wheel", (e) => {
    if (!lastCam || !envRoot.visible || !extras.visible || !pultG.visible) return; const b = ctx.canvas.getBoundingClientRect(); ndc.set((e.clientX - b.left) / b.width * 2 - 1, -(e.clientY - b.top) / b.height * 2 + 1); rc.setFromCamera(ndc, lastCam);
    if (!rc.intersectObject(cardM).length) return; e.preventDefault(); e.stopImmediatePropagation(); view.follow = false; view.goal = clamp(view.goal + Math.sign(e.deltaY) * 2, 0, maxTop());
  }, { passive: false, capture: true });
  const mouse = { x: 0, y: 0 };
  ctx.canvas.addEventListener("pointermove", (e) => { const b = ctx.canvas.getBoundingClientRect(); mouse.x = (e.clientX - b.left) / b.width * 2 - 1; mouse.y = (e.clientY - b.top) / b.height * 2 - 1; });

  // Inhalt des Pults aus dem Puzzle-Zustand der App
  const conv = (s) => { try { return window.__notation ? window.__notation(s) : s; } catch (e) { return s; } };
  let pultSig = "";
  function syncPult(st) {
    const sig = st ? [st.id, st.ply, st.done, st.failed, st.revealed, st.sans.length, st.ana ? st.ana.idx + ":" + st.ana.sans.length + ":" + st.ana.own.join("") : "", window.__notation ? 1 : 0].join("|") : "-";
    if (sig === pultSig) return; pultSig = sig;
    rows = []; cur = -1; sepAt = -1; head = { left: "Z Ü G E", right: "" };
    if (st) {
      const f = st.fen0.trim().split(/\s+/); startNo = parseInt(f[5] || "1", 10) || 1; blackFirst = (f[1] || "w") === "b";
      if (st.ana) {
        st.ana.sans.forEach((s, i) => { if (i) rows.push({ s: conv(s || "?"), k: st.ana.own[i] ? "own" : i === 1 && !st.solverFirst ? "hist" : "puz" }); });
        cur = st.ana.idx - 1; head.right = "Analyse";
      } else {
        st.sans.slice(0, st.ply).forEach((s, i) => rows.push({ s: conv(s), k: i === 0 && !st.solverFirst ? "hist" : "puz" }));
        cur = rows.length - 1;
        const solverWhite = st.solverFirst ? !blackFirst : blackFirst, toMoveWhite = (st.ply % 2 === 0) !== blackFirst;
        if (st.done) { const bad = st.failed || st.revealed; head.right = bad ? (st.revealed ? "Lösung gezeigt" : "Mit Fehler") : "✓ Gelöst"; head.ok = !bad; head.bad = bad; }
        else head.right = (toMoveWhite ? "Weiß" : "Schwarz") + " am Zug" + (toMoveWhite === solverWhite ? " (du)" : "");
      }
      sepAt = st.solverFirst ? 0 : 1; if (sepAt >= rows.length) sepAt = -1; if (sepAt === 0) sepAt = -1;   // vor dem ersten eigenen Zug, nicht ganz oben
    }
    follow(); if (st && st.ply <= 1 && !st.ana) view.top = view.goal; drawSheet();
  }

  // ------------------------------------------- Bewertungsbalken (nach dem Loesen)
  const evalG = new T.Group(); evalG.position.set(5.36, 0, 0); evalG.visible = false; extras.add(evalG);
  const ev = { on: false, rise: 0, f: 0.5, to: 0.5, label: "", white: true, forced: undefined }, [tagT, tc] = canvasT(256, 144);
  renderer.localClippingEnabled = true;
  const cutW = new T.Plane(new T.Vector3(0, 0, 1), 0), cutB = new T.Plane(new T.Vector3(0, 0, -1), 0), BL = 7.8, RAD = 0.085, BY = 0.085 + RAD * 0.8;
  const stoneBar = (cols, cut, o) => { const bk2 = bake(FRAME, cols, 1024, 128, null, 1), geo = new T.CylinderGeometry(RAD, RAD, BL, 28).rotateX(Math.PI / 2), P = geo.attributes.position, U = geo.attributes.uv;
    for (let i = 0; i < P.count; i++) U.setXY(i, P.getZ(i) / BL + 0.5, Math.atan2(P.getY(i), P.getX(i)) / 6.283 + 0.5);
    const m = new T.Mesh(geo, phys(Object.assign({ map: bk2.map, roughness: 0.2, clearcoat: 0.85, clearcoatRoughness: 0.12, envMapIntensity: 0.8, clippingPlanes: [cut], clipShadows: true }, o))); m.scale.y = 0.8; m.position.y = BY; return m; };
  const evW = stoneBar(["#000", "#000", "#000", "#000", "#e4e0d8", "#8d8880", "#000"], cutW, { color: 0xe6e6e6 }), evB = stoneBar(["#000", "#000", "#000", "#000", "#141416", "#4c4c55", "#000"], cutB, { roughness: 0.2, clearcoat: 0.45, envMapIntensity: 0.3 });
  const evF = new T.Group();
  (function bar() {
    const rail = new T.Mesh(new T.BoxGeometry(0.3, 0.085, BL + 0.24), matFrame); rail.position.y = 0.0425;
    const cap = (z) => { const m = new T.Mesh(new T.CylinderGeometry(0.075, 0.075, 0.07, 24).rotateX(Math.PI / 2), brass); m.position.set(0, BY, z); return m; };
    const ring = new T.Mesh(new T.CylinderGeometry(RAD + 0.025, RAD + 0.025, 0.045, 32).rotateX(Math.PI / 2), brass); ring.scale.y = 0.85; ring.position.y = BY;
    const tag = new T.Mesh(new T.PlaneGeometry(0.76, 0.43), std({ map: tagT, roughness: 1, color: 0xd6d6d6, envMapIntensity: 0.35 })), tb = box(0.82, 0.49, 0.045, matFrame, 0, 0.5, 0); tag.rotation.x = tb.rotation.x = -0.95; tag.position.set(0, 0.519, 0.028);
    evF.add(ring, box(0.03, 0.3, 0.03, brass, 0, 0.3, -0.05), tb, tag);
    evalG.add(rail, cap(BL / 2 + 0.04), cap(-BL / 2 - 0.04), evW, evB, evF);
    for (let i = -4; i <= 4; i++) for (const sx of [-1, 1]) evalG.add(box(0.025, 0.006, i ? 0.025 : 0.06, brass, sx * 0.13, 0.087, i * BL / 8));
    evalG.traverse((m) => { if (m.isMesh && m !== tag) m.castShadow = m.receiveShadow = true; });
  })();
  function drawTag() { const c = tc; c.fillStyle = ev.white ? "#f6f1e4" : "#1c1c20"; c.fillRect(0, 0, 256, 144); c.strokeStyle = ev.white ? "#cdbf9f" : "#4a4a52"; c.lineWidth = 4; c.strokeRect(8, 8, 240, 128); c.fillStyle = ev.white ? "#1d1811" : "#f1ede5"; c.font = "700 " + (ev.label.length > 4 ? 70 : 86) + "px " + SERIF; c.textAlign = "center"; c.textBaseline = "middle"; c.fillText(ev.label, 128, 78); tagT.needsUpdate = true; }
  // v: { cp } Hundertstel Bauern aus Sicht von Weiss, { mate } Zuege bis Matt (+ Weiss, - Schwarz), null = ausblenden
  function setEval(v) {
    if (!v) { ev.on = false; return; } if (!ev.on) ev.f = 0.5; ev.on = true;
    const mate = v.mate != null ? v.mate : null, cp = v.cp || 0, win = v.win != null ? v.win : mate > 0;
    ev.to = mate != null ? (win ? 1 : 0) : 0.5 + 0.5 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
    const lb = mate != null ? (mate ? "#" + (mate < 0 ? "-" : "") + Math.abs(mate) : "#") : (cp > 0 ? "+" : cp < 0 ? "−" : "") + (Math.abs(cp) / 100).toFixed(1), wh = ev.to >= 0.5;
    if (lb !== ev.label || wh !== ev.white) { ev.label = lb; ev.white = wh; drawTag(); }
  }
  // Engine-Wert: in der Analyse nimmt der Balken den Wert der App (Stockfish rechnet dort ohnehin),
  // sonst einmal je Endstellung selbst fragen (/api/drill/analyse). Ohne Engine bleibt er verborgen.
  const evCache = new Map(); let evWant = "", evBusy = false;
  // Engine-Antwort -> Balkenwert. Partie zu Ende (Matt): voller Balken fuer den Sieger, Schild "#"
  const fromResp = (r) => {
    if (!r) return null;
    if (r.over) return r.result === "1-0" ? { mate: 0, win: true } : r.result === "0-1" ? { mate: 0, win: false } : { cp: 0 };
    const l = r.lines && r.lines[0]; if (!l) return null;
    if (l.mateWhite != null) return { mate: l.mateWhite, win: l.mateWhite > 0 };
    return l.cpWhite != null ? { cp: l.cpWhite } : null;
  };
  function syncEval(st) {
    if (ev.forced !== undefined) { setEval(ev.forced); return; }
    if (!st || !(st.done || st.ana) || !evalOn) { setEval(null); return; }
    const fen = st.ana ? st.ana.fen : st.fens[st.ply]; if (!fen) { setEval(null); return; }
    const pe = window.__ptEval; if (pe && pe.fen === fen && (pe.over || (pe.lines && pe.lines.length))) evCache.set(fen, fromResp(pe));
    if (evCache.has(fen)) { setEval(evCache.get(fen)); return; }
    if (st.ana) return;                                   // die App rechnet gerade (oder Engine aus)
    if (evBusy || evWant === fen) return; evWant = fen; evBusy = true;
    fetch("/api/drill/analyse", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fen, depth: 14, multipv: 1 }) })
      .then((r) => (r.ok ? r.json() : null)).then((r) => { evCache.set(fen, fromResp(r)); })
      .catch(() => evCache.set(fen, null)).finally(() => { evBusy = false; });
  }

  // ----------------------------------------------------------------- Modi
  // aus (altes Brett, nur Rueckfall) | brett (nur das Holzbrett) | minimal (Brett, Tisch, Figuren) | klassisch (heller Raum, Tisch, Stuhl) | geist (Geisterzimmer)
  let mode = "aus", world = null, pultOn = true, evalOn = true, loadingW = null;
  const base = ctx.base || {}, tm0 = { tm: renderer.toneMapping, ex: renderer.toneMappingExposure, env: null, envI: 1 };
  const KEY0 = key.position.clone(), FILL0 = fill.position.clone();
  async function setMode(m) {
    if (!["aus", "brett", "minimal", "klassisch", "geist"].includes(m)) m = "aus";
    if ((m === "minimal" || m === "klassisch") && !world) world = await (loadingW || (loadingW = buildWorld("klassisch").catch((e) => { loadingW = null; throw e; })));
    const was = mode; mode = m; const on = m !== "aus", z = m === "geist";
    if (on && was === "aus") { tm0.tm = renderer.toneMapping; tm0.ex = renderer.toneMappingExposure; tm0.env = scene.environment; tm0.envI = scene.environmentIntensity; }
    for (const k of ["hemi", "sun", "fill", "frame", "top"]) if (base[k]) base[k].visible = !on || (m === "brett" && k !== "frame" && k !== "top");
    envRoot.visible = on;
    if (!on) { renderer.toneMapping = tm0.tm; renderer.toneMappingExposure = tm0.ex; scene.environment = tm0.env || base.env || null; scene.environmentIntensity = tm0.envI; return mode; }
    const solo = m === "brett"; lightsG.visible = takenG.visible = !solo;
    if (solo) { // nur das Holzbrett: Licht und Farben der normalen 3D-Ansicht, keine Umgebung
      renderer.toneMapping = tm0.tm; renderer.toneMappingExposure = tm0.ex; scene.environment = tm0.env || base.env || null; scene.environmentIntensity = tm0.envI;
      room.visible = things.visible = candleL.visible = extras.visible = false; if (world) world.g.visible = false;
      skinKey = ""; return mode;
    }
    renderer.toneMapping = T.ACESFilmicToneMapping;
    room.visible = things.visible = z; candleL.visible = z;
    if (world) { world.g.visible = !z; world.dome.visible = world.chair.visible = m === "klassisch"; if (world.floor) world.floor.visible = m === "klassisch"; }
    extras.visible = true; applyExtras();   // Minimal: Bewertungsbalken ja, Pult nein
    if (z) {
      key.position.copy(KEY0); key.color.set(0xffe3bd); key.penumbra = 0.85; key.intensity = 1050; key.angle = 0.66; fill.position.copy(FILL0); fill.color.set(0xa9c2ff); fill.intensity = 0.2; hemi.intensity = 0.62;
      scene.environment = homeEnv; scene.environmentIntensity = 0.75; renderer.toneMappingExposure = 1.06;
    } else {
      const D = world.D, put = (l, q) => { const v = new T.Vector3(...q[0]).normalize().multiplyScalar(20); l.position.copy(v); l.color.setRGB(...q[1]); };
      put(key, D.key); key.intensity = D.key[2] * 400; key.angle = 0.78; key.penumbra = 0.35; put(fill, D.rim); fill.intensity = D.rim[2]; hemi.intensity = 0;
      scene.environment = world.env; scene.environmentIntensity = 1; renderer.toneMappingExposure = D.expo;
    }
    skinKey = ""; pultSig = ""; takenSig = "x";
    return mode;
  }
  function applyExtras() { pultG.visible = pultOn && mode !== "minimal"; if (notesG) notesG.visible = !pultOn; }

  // ------------------------------------------------------------ pro Bild
  let t = 0, calmCheck = 0;
  function update(dtMs, camera, now) {
    lastCam = camera; if (mode === "aus") return;
    const dt = Math.min(0.1, dtMs / 1000); t += dt;
    if (now - calmCheck > 1000) { calmCheck = now; try { calm = localStorage.getItem("ui.anim") === "off" || matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { calm = false; } }
    const g = ctx.ground && ctx.ground(), gs = g && g.state;
    const flip = !!(gs && gs.orientation === "black");
    envRoot.rotation.y = board.rotation.y = flip ? Math.PI : 0;   // Brett dreht zurueck: die Koordinaten sind schon fuer Schwarz gezeichnet
    const cols = ctx.colors ? ctx.colors() : null, style = ctx.style ? ctx.style() : "wood", sk = style + (cols ? cols.light + cols.dark : "") + flip;
    if (sk !== skinKey) { skinKey = sk; applySkin(style, cols, flip); }
    if (mode === "brett") return;
    syncTaken(gs, now);
    for (const d of drops) { const u = Math.min(1, (now - d.t0) / 380); d.g.position.y = calm ? 0 : (1 - ease(u)) * 1.4; }
    drops = drops.filter((d) => now - d.t0 < 400);
    let st = null; try { st = window.__ptState ? window.__ptState() : null; } catch (e) { st = null; }
    if (extras.visible) { syncPult(st); syncEval(st); }
    if (Math.abs(view.goal - view.top) > 0.002) { view.top += (view.goal - view.top) * (calm ? 1 : Math.min(1, dt * 10)); drawSheet(); }
    ev.rise += ((ev.on && extras.visible ? 1 : 0) - ev.rise) * (calm ? 1 : Math.min(1, dt * 6)); evalG.visible = ev.rise > 0.01; evalG.scale.y = Math.max(0.001, ev.rise);
    if (ev.rise > 0.85 || calm) ev.f += (ev.to - ev.f) * (calm ? 1 : Math.min(1, dt * 3.2));
    { const zc = BL / 2 - BL * clamp(ev.f, 0, 1); cutW.constant = -zc; cutB.constant = zc; evF.position.z = zc; }
    // world-Koordinaten der Schnittebenen folgen der Drehung der Umgebung
    if (flip) { cutW.normal.set(0, 0, -1); cutB.normal.set(0, 0, 1); } else { cutW.normal.set(0, 0, 1); cutB.normal.set(0, 0, -1); }
    const T0 = calm ? 1.3 : t, fl = 0.5 + 0.22 * Math.sin(T0 * 11) + 0.16 * Math.sin(T0 * 17.3 + 1) + 0.12 * Math.sin(T0 * 5.1);
    if (things.visible) { flame[0].material.opacity = 0.38 + 0.12 * fl; flame[1].scale.set(0.4, 0.86 + 0.16 * fl, 1); flame[1].position.x = flame[2].position.x = 0.02 * Math.sin(T0 * 7); candleL.intensity = 28 + 12 * fl; steam.forEach((s) => { const u = (T0 * 0.16 + s.userData.o) % 1; s.position.set(7.45 + Math.sin(u * 5 + s.userData.o * 9) * 0.2, 1.25 + u * 2.3, -2.9); s.material.opacity = Math.sin(u * Math.PI) * 0.13; s.scale.set(0.55 + u * 0.9, 0.9 + u * 1.1, 1); }); }
    if (world && world.g.visible && world.dome.visible) { const u = world.dome.material.uniforms; u.time.value = T0; u.glow.value = fl; }
    if (room.visible) {
      anim.fire.forEach((s, i) => { const u = (T0 * (0.75 + (i % 4) * 0.13) + s.userData.o * 3) % 1; s.position.set(s.userData.x * (1 - u * 0.75) + Math.sin(T0 * 6 + i) * 0.12, 1.5 + u * 4.2, 1.7 + (i % 3) * 0.25); s.scale.set((1 - u) * 2 + 0.25, (1 - u) * 2.6 + 0.4, 1); s.material.opacity = Math.sin(Math.min(1, u * 1.15) * Math.PI) * 0.62; }); anim.fireL.intensity = 330 + 260 * fl; anim.glow.material.opacity = 0.2 + 0.12 * fl;
      const p = anim.snow.geometry.attributes.position; if (!calm) { for (let i = 0; i < p.count; i++) { let y = p.getY(i) - dt * (0.5 + (i % 5) * 0.14); if (y < 0.2) y = 11; p.setY(i, y); p.setX(i, p.getX(i) + Math.sin(t * 0.8 + i) * dt * 0.12); } p.needsUpdate = true; }
      const n = new Date(), s = n.getSeconds(), m = n.getMinutes() + s / 60, h = n.getHours() % 12 + m / 60; anim.clock[0].rotation.z = -h / 12 * TAU; anim.clock[1].rotation.z = -m / 60 * TAU; anim.clock[2].rotation.z = -s / 60 * TAU;
      const tx = mouse.x * 0.28 * (flip ? -1 : 1); ghost.position.y = GY + Math.sin(T0 * 1.5) * 0.28; ghost.rotation.y += (tx - ghost.rotation.y) * Math.min(1, dt * 4); ghost.rotation.x += ((0.2 + Math.sin(T0 * 0.6) * 0.04) - ghost.rotation.x) * Math.min(1, dt * 4); ghost.rotation.z = Math.sin(T0 * 0.9) * 0.03; const bl = T0 % 4.3, cb = bl < 0.16 ? Math.abs(bl - 0.08) / 0.08 : 1; anim.eyes.forEach((e) => { e.scale.y = Math.max(0.08, cb); }); anim.arms.forEach((a, i) => { a.position.y = 5.6 + Math.sin(T0 * 1.5 + i) * 0.1; });
    }
  }
  // Labor: Balken mit festem Wert zeigen (undefined = wieder echt)
  function forceEval(v) { ev.forced = v; if (v === undefined) { ev.on = false; evCache.clear(); evWant = ""; } }
  return {
    setMode, update, mode: () => mode,
    setPult: (on) => { pultOn = !!on; applyExtras(); }, setEvalOn: (on) => { evalOn = !!on; }, forceEval,
    pult: () => pultOn, evalOn: () => evalOn,
  };
}
