import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import katex from 'katex';
import * as math from 'mathjs'

const lim = 10;
const dlim = lim;
const width = window.innerWidth, height = window.innerHeight;
let npart = 10000
let dt = 0.00875
let streakmultiplier = 0.3;
let size = 0.05
let alpha = 0.5;
let speed = 1;
let eulerson = true;
const slim = 0;
const fields = []; // compiled x', y', z' (math.js), filled by liveparse

let owed = 0;
let last = 0;

const viridis = ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'].map(h => new THREE.Color(h));
const plasma = ['#0d0887', '#7e03a8', '#cc4678', '#f89441', '#f0f921'].map(h => new THREE.Color(h));
const inferno = ['#000004', '#56106e', '#bb3754', '#f98c0a', '#fcffa4'].map(h => new THREE.Color(h));
const magma = ['#000004', '#51127c', '#b63679', '#fb8861', '#fcfdbf'].map(h => new THREE.Color(h));
const cividis = ['#00204d', '#414d6b', '#7c7b78', '#bcaf6f', '#ffea46'].map(h => new THREE.Color(h));
const cool = ['#00ffff', '#ff00ff'].map(h => new THREE.Color(h));
const white = ['#ffffff', '#ffffff'].map(h => new THREE.Color(h));
let selectcmap = viridis;
const tmp = new THREE.Color();


let positions = new Float32Array(npart * 3 )
let streaks = new Float32Array(npart * 3*2)
let colors = new Float32Array(npart * 3)
let linecolors = new Float32Array(npart * 3 * 2) // * 6 because rbg + 2pts per line DO NOT FORGET THIS
let speeds = new Float32Array(npart)
const axes = new Float32Array([lim, 0, 0, -lim, 0, 0,0,lim,0,0,-lim,0,0,0,lim,0,0,-lim])



function f(x, y, z){
	return [fields[0](x, y, z), fields[1](x, y, z), fields[2](x, y, z)];
}

function eulers(x,y,z, dt){
	const df = f(x,y,z);
	return [x,y,z].map((p, i)=>p+df[i]*dt)
}
function rk(x,y,z, dt){
	const k1 = f(x,y,z);
	const k2 = f(...[x,y,z].map((p, i)=>p+k1[i]*0.5*dt))
	const k3 = f(...[x,y,z].map((p, i)=>p+k2[i]*0.5*dt))
	const k4 = f(...[x,y,z].map((p, i)=>p+k3[i]*dt))
	return [x,y,z].map((p, i) => p + (k1[i] + 2 * (k2[i] + k3[i]) + k4[i]) * dt /6);
}
function mag(x,y,z){
	return Math.sqrt(x**2 + y**2 + z**2);
}

function mrand(){
	const u = 1 - Math.random();
	const v = 1 - Math.random();
	return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v) * lim/3
}


const getAverage = (arr) => arr.length ? arr.reduce((sum, num) => sum + num, 0) / arr.length : 0;
function vs(){
	const nspeeds = new Float32Array(speeds).sort()
	const vmin = getAverage(new Float32Array(nspeeds.subarray(0, Math.floor(npart*0.05))));
	nspeeds.sort((a,b)=>b-a);
	const vmax = getAverage(new Float32Array(nspeeds.subarray(0, Math.floor(npart*0.05))))
	return [vmin, vmax];
}

function cmap(t, stops, out) {
	const s = t * (stops.length - 1);          // where t lands along the list, e.g. 2.7
	const k = Math.min(Math.floor(s), stops.length - 2); // which pair (left color index); keeps t=1 in range
	return out.lerpColors(stops[k], stops[k + 1], s - k); // blend within that pair
}


function fillpos(npart){
	for(let i = 0; i < npart * 3; i++){
		positions[i] = mrand()
	}
}
function segements(npart, positions, streaks){
	for(let i = 0; i < npart; i++){
		let n = i * 6;
		let m = i * 3;
		streaks[n] = positions[m];
		streaks[n+1] = positions[m+1]
		streaks[n+2] = positions[m+2]
		const tmp = f(positions[m],positions[m+1],positions[m+2]).map(a => a * streakmultiplier);
		const [x,y,z]=tmp;
		streaks[n+3] = positions[m] - x;
		streaks[n+4] = positions[m+1] - y;
		streaks[n+5] = positions[m+2] - z;
	}
}

function draw(npart){
	fillpos(npart, positions);
	segements(npart, positions, streaks);
	lgeo.setPositions(streaks);
	lgeo.setColors(linecolors);
	geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
	geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
}


// (sin -> Math.sin, ^ -> Math.pow, pi/e -> Math.PI/Math.E, 2x -> 2 * x)
const tojs = { implicit: 'show', handler: (n, options) => {
	if (n.type === 'FunctionNode') return 'Math.' + n.fn.name + '(' + n.args.map(a => a.toString(options)).join(', ') + ')';
	if (n.type === 'OperatorNode' && n.op === '^') return 'Math.pow(' + n.args[0].toString(options) + ', ' + n.args[1].toString(options) + ')';
	if (n.type === 'SymbolNode' && n.name === 'pi') return 'Math.PI';
	if (n.type === 'SymbolNode' && n.name === 'e') return 'Math.E';
}};


function liveparse(i, text){
	const err = document.getElementById('field-error');
	try{
		const tree = math.parse(text);
		const mtest = tree.compile().evaluate({x: 0.1, y: 0.2, z: 0.3});
		if (typeof mtest !== 'number' || !Number.isFinite(mtest)) throw new Error("doesn't give a number");
		const fn = new Function('x', 'y', 'z', 'return ' + tree.toString(tojs) + ';'); 
		const test = fn(0.1, 0.2, 0.3); 
		if (typeof test !== 'number' || !Number.isFinite(test)) throw new Error("doesn't give a number");
		fields[i] = fn;
		katex.render(tree.toTex(), document.getElementById(['fx-tex', 'fy-tex', 'fz-tex'][i]), {throwOnError: false});
		err.textContent = '';
	}
	catch (e){
		err.textContent = "xyz"[i] + "': " + e.message; // old field keeps running
	}
}

liveparse(0, document.getElementById('fx').value);
liveparse(1, document.getElementById('fy').value);
liveparse(2, document.getElementById('fz').value);


const camera = new THREE.PerspectiveCamera( 70, width / height, 0.01, 100);
camera.position.x = 10;
camera.position.y = 10;
camera.position.z = 10;

const scene = new THREE.Scene();

const geo = new THREE.BufferGeometry();
const lgeo = new LineSegmentsGeometry();
const ageo = new LineSegmentsGeometry();

const pmat = new THREE.PointsMaterial( { size: size, vertexColors: true } );
//const pmat = new THREE.PointsMaterial( { size: 0.05, vertexColors: true, blending: THREE.AdditiveBlending, depthWrite: false } );
const lmat = new LineMaterial({ linewidth: size *0.75, vertexColors: true, transparent: true, opacity: alpha, worldUnits: true})
const amat = new LineMaterial({linewidth: 0.05, worldUnits:true, color:'grey'});

ageo.setPositions(axes);

draw(npart);

const cloud = new THREE.Points( geo, pmat );
const lines = new LineSegments2( lgeo, lmat)
const ax = new LineSegments2(ageo, amat);
scene.add(ax);
scene.add( cloud );
scene.add(lines)

const renderer = new THREE.WebGLRenderer( { antialias: true } );
renderer.setSize( width, height );
renderer.setAnimationLoop( animate );
document.body.appendChild( renderer.domElement );
camera.up.set(0,0,1);
const controls = new OrbitControls( camera, renderer.domElement );


const refresh = document.getElementById('respawn')
refresh.addEventListener('click', (event)=>{
	npart = Number(document.getElementById('npart').value);
	positions = new Float32Array(npart * 3 )
	streaks = new Float32Array(npart * 3*2)
	colors = new Float32Array(npart * 3)
	linecolors = new Float32Array(npart * 3 * 2)
	speeds = new Float32Array(npart)
	draw(npart);
})

const panel = document.getElementById('panel');
panel.addEventListener('input', (event) => {
	const source = event.target;

	switch(source.id){
		case 'method':
			eulerson = (source.value == 'euler') ? true : false;
			break;
		case 'dt':
			dt = Number(source.value);
			break;
		case 'alpha':
			alpha = Number( source.value);
			break;
		case 'size':
			size = Number(source.value);
			break;
		case 'streak':
			streakmultiplier = Number(source.value);
			break;
		case 'cmap':
			let str = 'selectcmap = ' + source.value;
			eval(str);
			break;
		case 'speed':
			speed = Number(source.value);
			break;
		case 'fx':
			liveparse(0, source.value);
			break;
		case 'fy':
			liveparse(1, source.value);
			break;
		case 'fz':
			liveparse(2, source.value);
			break;
	}
})


// animation
function animate( time ) {

	const ftime = (time-last)/1000;
	last = time;
	owed+=ftime *speed;
	owed = Math.min(owed, 0.5);

	pmat.size = size;
	lmat.linewidth = size *0.75;
	lmat.opacity = alpha;

	const step = eulerson ? eulers : rk;

	while(dt<=owed){
		// move
		for(let i = 0; i < npart; i++){
			const n = i * 3;
			const [x, y, z] = positions.subarray(n, n + 3);
			positions.set( step(x, y, z, dt), n );
		}

		// respawn
		for(let i = 0; i < npart; i ++){
			const n = i * 3;
			const [x, y, z] = positions.subarray(n, n + 3);
			let tmpspeed = mag(...f(x,y,z));
			speeds[i] = (tmpspeed);
			let scheck = tmpspeed <= slim;
			let dcheck = mag(x, y, z) >= dlim;
			if (scheck || dcheck || !Number.isFinite(tmpspeed)){
				positions.set(Array.from({length:3}, mrand), n)
				speeds[i] = mag(...f(...positions.subarray(n, n+3)))
			}
		}

		owed-=dt;
	}
	segements(npart, positions, streaks);
	const [vmin, vmax] = vs();
	for(let i = 0; i < npart; i ++){
		const t= Math.max(0, Math.min(1, (speeds[i]-vmin)/(vmax-vmin)));
		if (!Number.isFinite(t)){
			colors.fill(1)
			linecolors.fill(1)
		}else{
			cmap(t, selectcmap, tmp);
			colors.set([tmp.r, tmp.g, tmp.b], i * 3);
			linecolors.set([tmp.r, tmp.g, tmp.b, tmp.r, tmp.g, tmp.b], i * 6)
		}
	}

	geo.attributes.position.needsUpdate=true;
	geo.attributes.color.needsUpdate=true;
	lgeo.attributes.instanceStart.data.needsUpdate = true;
	lgeo.attributes.instanceColorStart.data.needsUpdate = true;

	renderer.render( scene, camera );
}
