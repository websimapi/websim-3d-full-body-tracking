import * as THREE from 'three';

const landmarkToBoneMap = {
    'left_shoulder': { bone: 'mixamorigLeftArm' },
    'right_shoulder': { bone: 'mixamorigRightArm' },
    'left_elbow': { bone: 'mixamorigLeftForeArm' },
    'right_elbow': { bone: 'mixamorigRightForeArm' },
    'left_wrist': { bone: 'mixamorigLeftHand' },
    'right_wrist': { bone: 'mixamorigRightHand' },
    'left_hip': { bone: 'mixamorigLeftUpLeg' },
    'right_hip': { bone: 'mixamorigRightUpLeg' },
    'left_knee': { bone: 'mixamorigLeftLeg' },
    'right_knee': { bone: 'mixamorigRightLeg' },
    'left_ankle': { bone: 'mixamorigLeftFoot' },
    'right_ankle': { bone: 'mixamorigRightFoot' },
    // Spine and head are more complex, handle separately
    // 'nose': { bone: 'mixamorigHead' }, 
};

const boneVectorMap = {
    // Arms
    'mixamorigLeftArm': { from: 'left_shoulder', to: 'left_elbow' },
    'mixamorigRightArm': { from: 'right_shoulder', to: 'right_elbow' },
    'mixamorigLeftForeArm': { from: 'left_elbow', to: 'left_wrist' },
    'mixamorigRightForeArm': { from: 'right_elbow', to: 'right_wrist' },
    
    // Legs
    'mixamorigLeftUpLeg': { from: 'left_hip', to: 'left_knee' },
    'mixamorigRightUpLeg': { from: 'right_hip', to: 'right_knee' },
    'mixamorigLeftLeg': { from: 'left_knee', to: 'left_ankle' },
    'mixamorigRightLeg': { from: 'right_knee', to: 'right_ankle' },

    // Spine
    'mixamorigSpine': { from: 'hips', to: 'shoulders' }
};

const hips = new THREE.Vector3();
const shoulders = new THREE.Vector3();
const vec1 = new THREE.Vector3();
const vec2 = new THREE.Vector3();
const boneQuat = new THREE.Quaternion();

function getLandmark(name, pose) {
    const landmark = pose.find(lm => lm.name === name);
    return new THREE.Vector3(-landmark.x, -landmark.y, -landmark.z);
}

export function rigPose(pose, model) {
    if (!pose || !model) return;
    
    const worldLandmarks = pose.map(lm => ({
        ...lm,
        name: PoseLandmarker.POSE_LANDMARKS[pose.indexOf(lm)].name
    }));

    const boneCache = {};
    model.traverse(node => {
        if (node.isBone) {
            boneCache[node.name] = node;
        }
    });

    // --- Special Cases: Hips and Spine ---
    const leftHip = getLandmark('left_hip', worldLandmarks);
    const rightHip = getLandmark('right_hip', worldLandmarks);
    const leftShoulder = getLandmark('left_shoulder', worldLandmarks);
    const rightShoulder = getLandmark('right_shoulder', worldLandmarks);

    hips.addVectors(leftHip, rightHip).multiplyScalar(0.5);
    shoulders.addVectors(leftShoulder, rightShoulder).multiplyScalar(0.5);

    // Position root
    const hipsBone = boneCache['mixamorigHips'];
    if (hipsBone) {
        hipsBone.position.copy(hips).multiplyScalar(3.5); // Scale factor might need adjustment
        hipsBone.position.y -= 1.0; // Offset to align with ground
    }
    
    // Rotate Spine
    const spineBone = boneCache['mixamorigSpine'];
    if (spineBone) {
        vec1.subVectors(shoulders, hips).normalize();
        
        // Default spine vector is along Y axis
        vec2.set(0, 1, 0);

        boneQuat.setFromUnitVectors(vec2, vec1);
        spineBone.quaternion.slerp(boneQuat, 0.9);
    }
    
    // --- Rotate other bones ---
    for (const boneName in boneVectorMap) {
        const bone = boneCache[boneName];
        if (!bone) continue;

        const { from, to } = boneVectorMap[boneName];

        const fromVec = (from === 'hips') ? hips : (from === 'shoulders') ? shoulders : getLandmark(from, worldLandmarks);
        const toVec = (to === 'hips') ? hips : (to === 'shoulders') ? shoulders : getLandmark(to, worldLandmarks);

        vec1.subVectors(toVec, fromVec).normalize();

        // Get the bone's default direction by looking at its first child's position
        // This is a simplified way to get the bone's "natural" direction vector
        const child = bone.children[0];
        if (child) {
            vec2.copy(child.position).normalize();
        } else {
             // Fallback for end bones (e.g., hands) - might not be accurate
            vec2.set(0, 1, 0); // Assume a default direction, may need per-bone adjustment
            if (boneName.includes('Leg')) vec2.set(0, -1, 0);
        }
        
        boneQuat.setFromUnitVectors(vec2, vec1);

        // We use slerp for smoother transitions
        bone.quaternion.slerp(boneQuat, 0.9);
    }
}

// Monkey-patch PoseLandmarker to include landmark names
// This avoids having to look up indices later.
const landmarkNames = [
    "nose", "left_eye_inner", "left_eye", "left_eye_outer", "right_eye_inner", "right_eye", "right_eye_outer",
    "left_ear", "right_ear", "mouth_left", "mouth_right", "left_shoulder", "right_shoulder", "left_elbow",
    "right_elbow", "left_wrist", "right_wrist", "left_pinky", "right_pinky", "left_index", "right_index",
    "left_thumb", "right_thumb", "left_hip", "right_hip", "left_knee", "right_knee", "left_ankle", "right_ankle",
    "left_heel", "right_heel", "left_foot_index", "right_foot_index"
];

PoseLandmarker.POSE_LANDMARKS = landmarkNames.map((name, index) => ({
    name: name,
    index: index
}));

