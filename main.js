import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { PoseLandmarker, FilesetResolver } from '@mediapipe/tasks-vision';
import { rigPose } from './pose-to-rig.js';

let poseLandmarker;
let scene, camera, renderer, model, mixer;
const clock = new THREE.Clock();
let lastVideoTime = -1;
let idleAction;
let isTracking = false;

const video = document.getElementById('webcam');
const canvas = document.getElementById('output_canvas');
const loadingEl = document.getElementById('loading');
const instructionsEl = document.getElementById('instructions');

const modelPath = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';

function loadModelWithProgress(url) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.responseType = 'blob';

        xhr.onprogress = (event) => {
            if (event.lengthComputable) {
                const percentComplete = (event.loaded / event.total) * 100;
                loadingEl.querySelector('p').textContent = `Loading AI model (${Math.round(percentComplete)}%)...`;
            }
        };

        xhr.onload = () => {
            if (xhr.status === 200) {
                resolve(xhr.response);
            } else {
                reject(new Error(`Failed to load model: ${xhr.statusText}`));
            }
        };

        xhr.onerror = () => {
            reject(new Error('Network error while loading model.'));
        };

        xhr.send();
    });
}

async function setupMediaPipe() {
    try {
        const [vision, modelBlob] = await Promise.all([
            FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.12/wasm"),
            loadModelWithProgress(modelPath)
        ]);

        const modelUrl = URL.createObjectURL(modelBlob);

        poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
                modelAssetPath: modelUrl,
                delegate: "GPU"
            },
            runningMode: "VIDEO",
            numPoses: 1,
            outputSegmentationMasks: false,
        });

        console.log("Pose Landmarker loaded.");
        loadingEl.style.display = 'none';
        instructionsEl.style.display = 'block';

        // Clean up the blob URL after loading
        URL.revokeObjectURL(modelUrl);

    } catch (error) {
        console.error("Failed to load MediaPipe models:", error);
        loadingEl.innerHTML = `<p>Failed to load AI models. <br>This can happen on some browsers or networks. <br>Please refresh to try again.</p>`;
        loadingEl.style.color = 'red';
    }
}

function setupThree() {
    scene = new THREE.Scene();
    scene.background = null; // Transparent background

    camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 1000);
    camera.position.set(0, 1.5, 4); // Adjusted camera position for better initial view
    camera.lookAt(0, 1, 0);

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
            idleAction = mixer.clipAction(idleClip);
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

    if (video.readyState >= 2 && video.currentTime !== lastVideoTime) {
        lastVideoTime = video.currentTime;
        poseLandmarker.detectForVideo(video, performance.now(), (result) => {
            if (result.landmarks && result.landmarks.length > 0) {
                if (!isTracking) {
                    isTracking = true;
                    if (idleAction) idleAction.fadeOut(0.5);
                }
                const pose = result.landmarks[0];
                rigPose(pose, model);
            } else {
                if (isTracking) {
                    isTracking = false;
                    if (idleAction) idleAction.reset().fadeIn(0.5).play();
                }
            }
        });
    }

    // Update mixer for idle animation
    if (mixer && !isTracking) {
        mixer.update(delta);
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
            if (!poseLandmarker) return; // Don't start if mediapipe failed
            instructionsEl.style.display = 'none';
            setupThree();
        });
    }).catch(err => {
        console.error("Error accessing webcam:", err);
        instructionsEl.innerHTML = `<p>Error accessing webcam. <br>Please grant permission and refresh.</p>`;
        if(loadingEl.style.display === 'none'){
            instructionsEl.style.display = 'block';
        }
    });
}

start();