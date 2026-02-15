/**
 * Pose Detection Module (ES module)
 *
 * Wraps MediaPipe PoseLandmarker for real-time body-pose tracking.
 * Exposes a global `PoseDetection` object that the main app script uses.
 */

import {
    PoseLandmarker,
    FilesetResolver,
    DrawingUtils,
} from 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/vision_bundle.mjs';

const PoseDetection = (() => {

    let poseLandmarker = null;
    let lastVideoTime = -1;
    let animationFrameId = null;

    /* Callback supplied by app.js */
    let onResult = null;
    let onStatusChange = null;

    async function init() {
        let delegate = 'GPU';
        try {
            const vision = await FilesetResolver.forVisionTasks(
                'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm',
            );
            try {
                poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
                    baseOptions: { modelAssetPath: '/static/models/pose_landmarker_heavy.task', delegate },
                    outputSegmentationMasks: true,
                    runningMode: 'VIDEO',
                    numPoses: 1,
                });
            } catch (_gpuErr) {
                console.warn('GPU delegate failed, falling back to CPU');
                delegate = 'CPU';
                poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
                    baseOptions: { modelAssetPath: '/static/models/pose_landmarker_heavy.task', delegate },
                    outputSegmentationMasks: true,
                    runningMode: 'VIDEO',
                    numPoses: 1,
                });
            }
            if (onStatusChange) onStatusChange('ready');
        } catch (err) {
            console.error('PoseLandmarker init error:', err);
            if (onStatusChange) onStatusChange('error', err.message);
        }
    }

    function startDetection(video, poseCanvas) {
        if (!poseLandmarker || !video) return;

        const canvasCtx = poseCanvas.getContext('2d');
        const drawingUtils = canvasCtx ? new DrawingUtils(canvasCtx) : null;

        function detect() {
            if (video.videoWidth === 0 || video.videoHeight === 0) {
                animationFrameId = requestAnimationFrame(detect);
                return;
            }
            if (video.currentTime !== lastVideoTime) {
                lastVideoTime = video.currentTime;
                try {
                    const detection = poseLandmarker.detectForVideo(video, performance.now());
                    if (detection.landmarks && detection.landmarks.length > 0) {
                        const lm = detection.landmarks[0];
                        if (!lm) { if (onResult) onResult(null); animationFrameId = requestAnimationFrame(detect); return; }

                        // Draw skeleton
                        if (canvasCtx && drawingUtils) {
                            canvasCtx.clearRect(0, 0, poseCanvas.width, poseCanvas.height);
                            drawingUtils.drawLandmarks(lm, { radius: (d) => DrawingUtils.lerp(d.from.z, -0.15, 0.1, 5, 1) });
                            drawingUtils.drawConnectors(lm, PoseLandmarker.POSE_CONNECTIONS);
                        }

                        const wl = detection.worldLandmarks?.[0];
                        if (onResult) {
                            onResult({
                                landmarks: {
                                    leftShoulder:  lm[11], rightShoulder: lm[12],
                                    leftElbow:     lm[13], rightElbow:    lm[14],
                                    leftWrist:     lm[15], rightWrist:    lm[16],
                                    leftHip:       lm[23], rightHip:      lm[24],
                                    leftKnee:      lm[25], rightKnee:     lm[26],
                                    leftAnkle:     lm[27], rightAnkle:    lm[28],
                                },
                                worldLandmarks: {
                                    leftShoulder:  wl ? wl[11] : undefined,
                                    rightShoulder: wl ? wl[12] : undefined,
                                    leftElbow:     wl ? wl[13] : undefined,
                                    rightElbow:    wl ? wl[14] : undefined,
                                    leftHip:       wl ? wl[23] : undefined,
                                    rightHip:      wl ? wl[24] : undefined,
                                },
                            });
                        }
                    } else {
                        if (onResult) onResult(null);
                    }
                } catch (err) {
                    console.error('Pose detection error:', err);
                }
            }
            animationFrameId = requestAnimationFrame(detect);
        }

        detect();
    }

    function stop() {
        if (animationFrameId) cancelAnimationFrame(animationFrameId);
        animationFrameId = null;
    }

    function setOnResult(fn) { onResult = fn; }
    function setOnStatusChange(fn) { onStatusChange = fn; }

    return { init, startDetection, stop, setOnResult, setOnStatusChange };
})();

// Expose globally so non-module scripts (app.js) can reach it
window.PoseDetection = PoseDetection;
export default PoseDetection;
