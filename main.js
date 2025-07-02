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
const debugLogEl = document.getElementById('debug-log');

let logCount = 0;
function log(message) {
    console.log(message);
    if (debugLogEl) {
        debugLogEl.style.display = 'block';
        logCount++;
        const logContent = `${logCount}: ${message}<br>`; 
        
        // Add copy button if it doesn't exist
        if (!document.getElementById('copy-logs-btn')) {
            const copyBtn = document.createElement('button');
            copyBtn.id = 'copy-logs-btn';
            copyBtn.textContent = '📋 Copy Logs';
            copyBtn.onclick = copyLogsToClipboard;
            debugLogEl.prepend(copyBtn);
        }
        
        debugLogEl.innerHTML = debugLogEl.innerHTML.replace('<button', logContent + '<button');
    }
}

function copyLogsToClipboard() {
    const logText = debugLogEl.innerText;
    // Remove the copy button text from the logs
    const cleanLogText = logText.replace('📋 Copy Logs', '').trim();
    
    navigator.clipboard.writeText(cleanLogText).then(() => {
        const btn = document.getElementById('copy-logs-btn');
        const originalText = btn.textContent;
        btn.textContent = '✅ Copied!';
        setTimeout(() => {
            btn.textContent = originalText;
        }, 2000);
    }).catch(err => {
        console.error('Failed to copy logs:', err);
        // Fallback for older browsers
        const textArea = document.createElement('textarea');
        textArea.value = cleanLogText;
        document.body.appendChild(textArea);
        textArea.select();
        document.execCommand('copy');
        document.body.removeChild(textArea);
        
        const btn = document.getElementById('copy-logs-btn');
        const originalText = btn.textContent;
        btn.textContent = '✅ Copied!';
        setTimeout(() => {
            btn.textContent = originalText;
        }, 2000);
    });
}

const modelPath = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_heavy/float16/1/pose_landmarker_heavy.task';

function loadModelWithProgress(url) {
    return new Promise((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('GET', url, true);
        xhr.responseType = 'blob';

        xhr.onprogress = (event) => {
            if (event.lengthComputable) {
                const percentComplete = (event.loaded / event.total) * 100;
                const message = `Loading AI model (${Math.round(percentComplete)}%)...`;
                loadingEl.querySelector('p').textContent = message;
                log(`Model download progress: ${Math.round(percentComplete)}%`);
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
    log('Starting MediaPipe setup...');
    try {
        log('Creating FilesetResolver...');
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.12/wasm");
        log('FilesetResolver created.');

        log('Downloading pose landmarker model...');
        const modelBlob = await loadModelWithProgress(modelPath);
        log('Model downloaded.');

        const modelUrl = URL.createObjectURL(modelBlob);
        log('Creating PoseLandmarker from options...');

        poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
            baseOptions: {
                modelAssetPath: modelUrl,
                delegate: "GPU"
            },
            runningMode: "VIDEO",
            numPoses: 1,
            outputSegmentationMasks: false,
        });
        
        log('Pose Landmarker created successfully.');

        console.log("Pose Landmarker loaded.");
        loadingEl.style.display = 'none';
        instructionsEl.style.display = 'block';

        // Clean up the blob URL after loading
        URL.revokeObjectURL(modelUrl);

    } catch (error) {
        const errorMessage = `Failed to load AI models. This can happen on some browsers or networks. Please refresh to try again. Details: ${error.message}`;
        log(`ERROR: ${errorMessage}`);
        console.error("Failed to load MediaPipe models:", error);
        loadingEl.innerHTML = `<p>${errorMessage.replace(/\n/g, '<br>')}</p>`;
        loadingEl.style.color = 'red';
    }
}

function setupThree() {
    log('Setting up Three.js scene...');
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
    log('Loading 3D robot model...');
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
        log('3D robot model loaded.');

        // Setup idle animation
        mixer = new THREE.AnimationMixer(model);
        const idleClip = THREE.AnimationClip.findByName(gltf.animations, 'Idle');
        if (idleClip) {
            idleAction = mixer.clipAction(idleClip);
            idleAction.play();
        }

        // Start animation loop after model is loaded
        log('Starting animation loop.');
        animate();
    }, undefined, (error) => {
        console.error(error);
        log(`ERROR: Failed to load 3D model. ${error}`);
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
        if (!isTracking) {
             log('Video stream detected, starting pose detection.');
        }
        lastVideoTime = video.currentTime;
        poseLandmarker.detectForVideo(video, performance.now(), (result) => {
            if (result.landmarks && result.landmarks.length > 0) {
                if (!isTracking) {
                    isTracking = true;
                    if (idleAction) idleAction.fadeOut(0.5);
                    log('Pose detected, enabling tracking.');
                }
                const pose = result.landmarks[0];
                rigPose(pose, model);
            } else {
                if (isTracking) {
                    isTracking = false;
                    if (idleAction) idleAction.reset().fadeIn(0.5).play();
                    log('Pose lost, returning to idle animation.');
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

    if (!poseLandmarker) {
        log('MediaPipe setup failed. Halting execution.');
        return;
    }

    log('Requesting camera access...');
    navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 480 },
        audio: false,
    }).then(stream => {
        log('Camera access granted.');
        video.srcObject = stream;
        video.addEventListener('loadeddata', () => {
            if (!poseLandmarker) return; // Don't start if mediapipe failed
            log('Video data loaded, setting up 3D scene.');
            instructionsEl.style.display = 'none';
            setupThree();
        });
    }).catch(err => {
        const errorMessage = `Error accessing webcam. Please grant permission and refresh. Details: ${err.message}`;
        log(`ERROR: ${errorMessage}`);
        console.error("Error accessing webcam:", err);
        instructionsEl.innerHTML = `<p>${errorMessage.replace(/\n/g, '<br>')}</p>`;
        if(loadingEl.style.display === 'none'){
            instructionsEl.style.display = 'block';
        }
    });
}

start();