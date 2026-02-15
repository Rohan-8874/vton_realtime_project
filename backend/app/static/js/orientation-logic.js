/**
 * Orientation / Rotation Logic
 *
 * Calculates body yaw from shoulder landmarks, applies smoothing
 * and hysteresis, and maps to quantised rotation states.
 */

// eslint-disable-next-line no-unused-vars
const OrientationLogic = (() => {

    const ROTATION_CONFIG = {
        angleStep: 5,
        maxAngle: 45,
        smoothingAlpha: 0.25,
        hysteresis: 2.0,
    };

    let smoothedAngle = 0;
    let lastQuantizedAngle = 0;

    function calculateTorsoAngle(leftShoulder, rightShoulder) {
        const dx = leftShoulder.x - rightShoulder.x;
        const dz = leftShoulder.z - rightShoulder.z;
        return Math.atan2(dz, dx) * (180 / Math.PI);
    }

    function smoothAngle(rawAngle) {
        smoothedAngle =
            ROTATION_CONFIG.smoothingAlpha * rawAngle +
            (1 - ROTATION_CONFIG.smoothingAlpha) * smoothedAngle;
        return smoothedAngle;
    }

    function resetAngleSmoothing() {
        smoothedAngle = 0;
        lastQuantizedAngle = 0;
    }

    function getRotationState(rawAngle) {
        const { angleStep, maxAngle, hysteresis } = ROTATION_CONFIG;
        const smooth = smoothAngle(rawAngle);

        let direction = 'front';
        const absAngle = Math.abs(smooth);
        if (absAngle > hysteresis) {
            direction = smooth < 0 ? 'left' : 'right';
        }

        let quantized = Math.round(absAngle / angleStep) * angleStep;
        quantized = Math.min(quantized, maxAngle);

        const diff = Math.abs(quantized - lastQuantizedAngle);
        if (diff < hysteresis && lastQuantizedAngle !== 0) {
            quantized = lastQuantizedAngle;
        } else {
            lastQuantizedAngle = quantized;
        }

        if (direction === 'front' || quantized === 0) {
            return { angle: 0, direction: 'front', rawAngle: smooth, suffix: '_rot_00' };
        }

        const prefix = direction === 'left' ? 'L' : 'R';
        const suffix = `_rot_${prefix}${String(quantized).padStart(2, '0')}`;
        return { angle: quantized, direction, rawAngle: smooth, suffix };
    }

    function getShirtAngleType(angle, currentType) {
        const margin = 5;
        if (currentType === 'right-90')  { if (angle < 67.5 - margin) return 'right-45'; return 'right-90'; }
        if (currentType === 'right-45')  { if (angle > 67.5 + margin) return 'right-90'; if (angle < 22.5 - margin) return 'front'; return 'right-45'; }
        if (currentType === 'front')     { if (angle > 22.5 + margin) return 'right-45'; if (angle < -22.5 - margin) return 'left-45'; return 'front'; }
        if (currentType === 'left-45')   { if (angle < -67.5 - margin) return 'left-90'; if (angle > -22.5 + margin) return 'front'; return 'left-45'; }
        if (currentType === 'left-90')   { if (angle > -67.5 + margin) return 'left-45'; return 'left-90'; }
        if (angle > 67.5) return 'right-90';
        if (angle > 22.5) return 'right-45';
        if (angle < -67.5) return 'left-90';
        if (angle < -22.5) return 'left-45';
        return 'front';
    }

    function getAngleSuffix(type) {
        const map = { 'left-45': '-left-45', 'right-45': '-right-45', 'left-90': '-left-90', 'right-90': '-right-90', 'front': '-front' };
        return map[type] || '-front';
    }

    return {
        ROTATION_CONFIG,
        calculateTorsoAngle,
        smoothAngle,
        resetAngleSmoothing,
        getRotationState,
        getShirtAngleType,
        getAngleSuffix,
    };
})();
