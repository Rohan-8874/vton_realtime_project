/**
 * Garment Rotation Manager
 *
 * Applies real-time rotation / perspective transforms to garment
 * images based on detected body orientation.
 */

// eslint-disable-next-line no-unused-vars
const GarmentRotation = (() => {

    const PERSPECTIVE_CONFIGS = {
        shirt:   { horizontalShrink: 0.3,  verticalTaper: 0.1,  forwardPush: 0.2  },
        pants:   { horizontalShrink: 0.25, verticalTaper: 0.08, forwardPush: 0.15 },
        default: { horizontalShrink: 0.28, verticalTaper: 0.09, forwardPush: 0.18 },
    };

    function applyRotationToControlPoints(cp, rotationState, config) {
        config = config || PERSPECTIVE_CONFIGS.default;
        if (!rotationState || rotationState.direction === 'front') return cp;

        const angle = Math.abs(rotationState.rawAngle);
        const perspFactor = Math.min(angle / OrientationLogic.ROTATION_CONFIG.maxAngle, 1.0) * 0.15;
        const w = cp.topRight.x - cp.topLeft.x;
        const h = cp.bottomLeft.y - cp.topLeft.y;

        const m = {
            topLeft:     { ...cp.topLeft },
            topRight:    { ...cp.topRight },
            bottomLeft:  { ...cp.bottomLeft },
            bottomRight: { ...cp.bottomRight },
        };

        const shrinkX = w * perspFactor * config.horizontalShrink;
        const shrinkY = h * perspFactor * config.verticalTaper;

        if (rotationState.direction === 'left') {
            m.topRight    = { x: cp.topRight.x    - shrinkX, y: cp.topRight.y    + shrinkY };
            m.bottomRight = { x: cp.bottomRight.x - shrinkX, y: cp.bottomRight.y - shrinkY };
            m.topLeft     = { x: cp.topLeft.x     - shrinkX * config.forwardPush, y: cp.topLeft.y     - shrinkY * 0.3 };
            m.bottomLeft  = { x: cp.bottomLeft.x  - shrinkX * config.forwardPush, y: cp.bottomLeft.y  + shrinkY * 0.3 };
        } else {
            m.topLeft     = { x: cp.topLeft.x     + shrinkX, y: cp.topLeft.y     + shrinkY };
            m.bottomLeft  = { x: cp.bottomLeft.x  + shrinkX, y: cp.bottomLeft.y  - shrinkY };
            m.topRight    = { x: cp.topRight.x    + shrinkX * config.forwardPush, y: cp.topRight.y    - shrinkY * 0.3 };
            m.bottomRight = { x: cp.bottomRight.x + shrinkX * config.forwardPush, y: cp.bottomRight.y + shrinkY * 0.3 };
        }
        return m;
    }

    function drawRotatedGarment(ctx, image, controlPoints, rotationState, divisions, alpha, garmentType) {
        const cfg = PERSPECTIVE_CONFIGS[garmentType] || PERSPECTIVE_CONFIGS.default;
        const rp  = applyRotationToControlPoints(controlPoints, rotationState, cfg);
        divisions = divisions || 12;
        alpha = alpha != null ? alpha : 1.0;

        ctx.save();
        ctx.globalAlpha = alpha;

        const srcW = image.width, srcH = image.height;
        for (let row = 0; row < divisions; row++) {
            for (let col = 0; col < divisions; col++) {
                const u0 = col / divisions, u1 = (col + 1) / divisions;
                const v0 = row / divisions, v1 = (row + 1) / divisions;
                const sx0 = u0 * srcW, sx1 = u1 * srcW, sy0 = v0 * srcH, sy1 = v1 * srcH;
                const d00 = GarmentFitter.bilinearInterp(rp, u0, v0);
                const d10 = GarmentFitter.bilinearInterp(rp, u1, v0);
                const d01 = GarmentFitter.bilinearInterp(rp, u0, v1);
                const d11 = GarmentFitter.bilinearInterp(rp, u1, v1);
                GarmentFitter.drawTexturedTriangle(ctx, image, sx0, sy0, sx1, sy0, sx0, sy1, d00.x, d00.y, d10.x, d10.y, d01.x, d01.y);
                GarmentFitter.drawTexturedTriangle(ctx, image, sx1, sy0, sx1, sy1, sx0, sy1, d10.x, d10.y, d11.x, d11.y, d01.x, d01.y);
            }
        }
        ctx.restore();
    }

    function getRotationDebugInfo(rs) {
        if (!rs) return 'No rotation';
        return `${rs.rawAngle.toFixed(1)}° → ${rs.direction} ${rs.angle}°`;
    }

    return {
        PERSPECTIVE_CONFIGS,
        applyRotationToControlPoints,
        drawRotatedGarment,
        getRotationDebugInfo,
    };
})();
