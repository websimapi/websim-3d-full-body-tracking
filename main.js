import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { rigPose } from './pose-to-rig.js';

let poseLandmarker;
let scene, camera, renderer, model, mixer;
const clock = new THREE.Clock();
let lastVideoTime = -1;

const video = document.getElementById('webcam');
const canvas = document.getElementById('output_canvas');
const loadingEl = document.getElementById('loading');
const instructionsEl = document.getElementById('instructions');

async function setupMediaPipe() {
    try {
        const vision = await FilesetResolver.forVisionTasks(
            "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.12/wasm"
        );
        poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
                modelAssetPath: `https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`,
                delegate: "CPU"
            },
            runningMode: "VIDEO",
            numPoses: 1,
            outputSegmentationMasks: false,
        });
        console.log("Pose Landmarker loaded.");
        loadingEl.style.display = 'none';
        instructionsEl.style.display = 'block';
    } catch (error) {
        console.error("Failed to load MediaPipe models:", error);
        loadingEl.innerHTML = `<p>Failed to load AI models. <br>Please check your connection and refresh.</p>`;
        loadingEl.style.color = 'red';
    }
}

function setupThree() {
    scene = new THREE.Scene();
    scene.background = null; // Transparent background

    camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.z = 5;
    camera.position.y = 1;

    renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: true });
    renderer.setSize(window.innerWidth, window.innerHeight);
    renderer.setPixelRatio(window.devicePixelRatio);
    renderer.shadowMap.enabled = true;

    const ambientLight = new THREE.AmbientLight(0xffffff, 1.5);
    scene.add(ambientLight);

    const directionalLight = new THREE.DirectionalLight(0xffffff, 2);
    directionalLight.position.set(3, 4, 5);
    directionalLight.castShadow = true;
    scene.add(directionalLight);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.target.set(0, 1, 0);

    const loader = new GLTFLoader();
    loader.load('https://assets.codepen.io/2666677/RobotExpressive.glb', (gltf) => {
        model = gltf.scene;
        model.scale.set(0.4, 0.4, 0.4);
        model.position.y = -1.5;
        model.traverse(node => {
            if (node.isMesh) {
                node.castShadow = true;
                node.receiveShadow = true;
            }
        });
        scene.add(model);
        console.log("Model loaded.");

        // Setup idle animation
        mixer = new THREE.AnimationMixer(model);
        const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
        if (idleClip) {
            const idleAction = mixer.clipAction(idleClip);
            idleAction.play();
        }

        // Start animation loop after model is loaded
        animate();
    }, undefined, (error) => {
        console.error(error);
    });
    
    const groundGeometry = new THREE.PlaneGeometry(10, 10);
    const groundMaterial = new THREE.ShadowMaterial({ opacity: 0.5 });
    const ground = new THREE.Mesh(groundGeometry, groundMaterial);
    ground.rotation.x = -Math.PI / 2;
    ground.position.y = -1.5;
    ground.receiveShadow = true;
    scene.add(ground);


    window.addEventListener('resize', onWindowResize);
}

function onWindowResize() {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
}

function animate() {
    requestAnimationFrame(animate);

    const delta = clock.getDelta();

    if (video.readyState >= 2) {
        if (video.currentTime !== lastVideoTime) {
            lastVideoTime = video.currentTime;
            poseLandmarker.detectForVideo(video, performance.now(), (result) => {
                if (result.landmarks && result.landmarks.length > 0) {
                     if (mixer) mixer.stopAllAction(); // Stop idle animation if tracking
                    const pose = result.landmarks[0];
                    rigPose(pose, model);
                } else {
                    if (mixer) mixer.update(delta * 0.5); // Play idle if not tracking
                }
            });
        }
    }
    
    renderer.render(scene, camera);
}


async function start() {
    await setupMediaPipe();

    navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
        audio: false,
    }).then(stream => {
        video.srcObject = stream;
        video.addEventListener('loadeddata', () => {
            instructionsEl.style.display = 'none';
            setupThree();
        });
    }).catch(err => {
        console.error("Error accessing webcam:", err);
        instructionsEl.innerHTML = `<p>Error accessing webcam. <br>Please grant permission and refresh.</p>`;
    });
}

start();