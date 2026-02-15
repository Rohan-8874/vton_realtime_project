/**
 * Garment Fitter
 *
 * Computes control-point quads from body landmarks and renders
 * perspective-warped garment images via Canvas 2D triangle subdivision.
 */

// eslint-disable-next-line no-unused-vars
const GarmentFitter = (() => {

    const smoothingPositions = new Map();
    const ALPHA = FitConfig.SMOOTHING_CONFIG.alpha;

    /* ---- Smoothing ---- */

    function smoothLandmark(key, current) {
        const prev = smoothingPositions.get(key);
        if (!prev) { smoothingPositions.set(key, { ...current }); return current; }
        const s = {
            x: ALPHA * current.x + (1 - ALPHA) * prev.x,
            y: ALPHA * current.y + (1 - ALPHA) * prev.y,
        };
        smoothingPositions.set(key, s);
        return s;
    }

    function resetSmoothing() { smoothingPositions.clear(); }

    /* ---- Shirt control points ---- */

    function calculateShirtControlPoints(landmarks, width, height) {
        const cfg = FitConfig.SHIRT_CONFIG;
        const { leftShoulder, rightShoulder, leftHip, rightHip, leftElbow, rightElbow } = landmarks;
        if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) return null;

        let ls = smoothLandmark('ls', { x: leftShoulder.x * width, y: leftShoulder.y * height });
        let rs = smoothLandmark('rs', { x: rightShoulder.x * width, y: rightShoulder.y * height });
        let lh = smoothLandmark('lh', { x: leftHip.x * width, y: leftHip.y * height });
        let rh = smoothLandmark('rh', { x: rightHip.x * width, y: rightHip.y * height });

        const le = leftElbow  ? smoothLandmark('le', { x: leftElbow.x  * width, y: leftElbow.y  * height }) : null;
        const re = rightElbow ? smoothLandmark('re', { x: rightElbow.x * width, y: rightElbow.y * height }) : null;

        if (ls.x > rs.x) [ls, rs] = [rs, ls];
        if (lh.x > rh.x) [lh, rh] = [rh, lh];

        const shoulderWidth = rs.x - ls.x;
        const torsoHeight   = Math.max(lh.y, rh.y) - Math.min(ls.y, rs.y);
        if (shoulderWidth < cfg.minShoulderWidth || torsoHeight < cfg.minTorsoHeight) return null;

        const avgZ = (leftShoulder.z + rightShoulder.z + leftHip.z + rightHip.z) / 4;
        const depthScale = Math.max(cfg.depthScaleMin, Math.min(cfg.depthScaleMax, 1 - avgZ * cfg.depthZMultiplier));

        const shoulderCenterX = (ls.x + rs.x) / 2;
        const shoulderCenterY = (ls.y + rs.y) / 2;
        const hipCenterY      = (lh.y + rh.y) / 2;

        let expandedTopHW  = (shoulderWidth / 2) * cfg.shoulderExpand * depthScale;
        const expandedBotHW = (shoulderWidth / 2) * cfg.bottomExpand  * depthScale;

        if (le && re) {
            const elbowHW = Math.abs(re.x - le.x) / 2;
            expandedTopHW = Math.max(expandedTopHW, elbowHW * cfg.elbowInfluence);
        }

        const finalBotHW = Math.max(expandedBotHW, expandedTopHW * cfg.bottomToTopMinRatio);
        const neckOff = torsoHeight * cfg.necklineOffsetPercent;
        const hemOff  = torsoHeight * (cfg.hemOffsetPercent + cfg.pantsOverlapPercent);

        return {
            topLeft:     { x: shoulderCenterX - expandedTopHW, y: shoulderCenterY - neckOff },
            topRight:    { x: shoulderCenterX + expandedTopHW, y: shoulderCenterY - neckOff },
            bottomLeft:  { x: shoulderCenterX - finalBotHW,    y: hipCenterY + hemOff },
            bottomRight: { x: shoulderCenterX + finalBotHW,    y: hipCenterY + hemOff },
        };
    }

    /* ---- Pants control points ---- */

    function calculatePantsControlPoints(landmarks, width, height) {
        const cfg = FitConfig.PANTS_CONFIG;
        const { leftHip, rightHip, leftAnkle, rightAnkle, leftKnee, rightKnee } = landmarks;
        if (!leftHip || !rightHip) return null;

        const leftBottom  = leftAnkle  || leftKnee;
        const rightBottom = rightAnkle || rightKnee;

        let lh = smoothLandmark('ph_lh', { x: leftHip.x  * width, y: leftHip.y  * height });
        let rh = smoothLandmark('ph_rh', { x: rightHip.x * width, y: rightHip.y * height });

        let la, ra;
        if (leftBottom && rightBottom) {
            la = smoothLandmark('ph_la', { x: leftBottom.x  * width, y: leftBottom.y  * height });
            ra = smoothLandmark('ph_ra', { x: rightBottom.x * width, y: rightBottom.y * height });
        } else {
            const legLen = height * cfg.estimatedLegLengthPercent;
            la = { x: lh.x, y: lh.y + legLen };
            ra = { x: rh.x, y: rh.y + legLen };
        }

        if (lh.x > rh.x) [lh, rh] = [rh, lh];
        if (la.x > ra.x) [la, ra] = [ra, la];

        const hipWidth    = rh.x - lh.x;
        const pantsHeight = Math.max(la.y, ra.y) - Math.min(lh.y, rh.y);
        if (hipWidth < cfg.minHipWidth || pantsHeight < cfg.minPantsHeight) return null;

        const avgZ = (leftHip.z + rightHip.z) / 2;
        const depthScale = Math.max(cfg.depthScaleMin, Math.min(cfg.depthScaleMax, 1 - avgZ * cfg.depthZMultiplier));

        const waistOff = pantsHeight * cfg.waistOffsetPercent;
        const hemOff   = pantsHeight * cfg.hemOffsetPercent;

        const hipCX = (lh.x + rh.x) / 2;
        const hipCY = (lh.y + rh.y) / 2;
        const ankCX = (la.x + ra.x) / 2;
        const ankCY = (la.y + ra.y) / 2;

        const waistHW  = (hipWidth / 2) * cfg.waistExpand  * depthScale;
        const ankleHW  = (hipWidth / 2) * cfg.ankleExpand  * depthScale;

        return {
            topLeft:     { x: hipCX - waistHW, y: hipCY - waistOff },
            topRight:    { x: hipCX + waistHW, y: hipCY - waistOff },
            bottomLeft:  { x: ankCX - ankleHW, y: ankCY + hemOff },
            bottomRight: { x: ankCX + ankleHW, y: ankCY + hemOff },
        };
    }

    /* ---- Drawing helpers ---- */

    function bilinearInterp(corners, u, v) {
        const top = {
            x: corners.topLeft.x + (corners.topRight.x - corners.topLeft.x) * u,
            y: corners.topLeft.y + (corners.topRight.y - corners.topLeft.y) * u,
        };
        const bot = {
            x: corners.bottomLeft.x + (corners.bottomRight.x - corners.bottomLeft.x) * u,
            y: corners.bottomLeft.y + (corners.bottomRight.y - corners.bottomLeft.y) * u,
        };
        return { x: top.x + (bot.x - top.x) * v, y: top.y + (bot.y - top.y) * v };
    }

    function drawTexturedTriangle(ctx, img, sx0, sy0, sx1, sy1, sx2, sy2, dx0, dy0, dx1, dy1, dx2, dy2) {
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(dx0, dy0);
        ctx.lineTo(dx1, dy1);
        ctx.lineTo(dx2, dy2);
        ctx.closePath();
        ctx.clip();

        const denom = sx0 * (sy1 - sy2) + sx1 * (sy2 - sy0) + sx2 * (sy0 - sy1);
        if (Math.abs(denom) < 0.0001) { ctx.restore(); return; }

        const m11 = (dx0 * (sy1 - sy2) + dx1 * (sy2 - sy0) + dx2 * (sy0 - sy1)) / denom;
        const m12 = (dx0 * (sx2 - sx1) + dx1 * (sx0 - sx2) + dx2 * (sx1 - sx0)) / denom;
        const m21 = (dy0 * (sy1 - sy2) + dy1 * (sy2 - sy0) + dy2 * (sy0 - sy1)) / denom;
        const m22 = (dy0 * (sx2 - sx1) + dy1 * (sx0 - sx2) + dy2 * (sx1 - sx0)) / denom;
        const m13 = (dx0 * (sx1 * sy2 - sx2 * sy1) + dx1 * (sx2 * sy0 - sx0 * sy2) + dx2 * (sx0 * sy1 - sx1 * sy0)) / denom;
        const m23 = (dy0 * (sx1 * sy2 - sx2 * sy1) + dy1 * (sx2 * sy0 - sx0 * sy2) + dy2 * (sx0 * sy1 - sx1 * sy0)) / denom;

        ctx.setTransform(m11, m21, m12, m22, m13, m23);
        ctx.drawImage(img, 0, 0);
        ctx.restore();
    }

    function drawPerspectiveWarpedGarment(ctx, img, dstCorners, alpha, feather) {
        const imgW = img.width, imgH = img.height;
        const offCanvas = document.createElement('canvas');
        const destW = Math.abs(Math.max(dstCorners.topRight.x, dstCorners.bottomRight.x) - Math.min(dstCorners.topLeft.x, dstCorners.bottomLeft.x)) + 100;
        const destH = Math.abs(Math.max(dstCorners.bottomLeft.y, dstCorners.bottomRight.y) - Math.min(dstCorners.topLeft.y, dstCorners.topRight.y)) + 100;
        offCanvas.width = destW;
        offCanvas.height = destH;
        const offCtx = offCanvas.getContext('2d');
        if (!offCtx) return;

        const minX = Math.min(dstCorners.topLeft.x, dstCorners.bottomLeft.x) - 50;
        const minY = Math.min(dstCorners.topLeft.y, dstCorners.topRight.y) - 50;

        const localDst = {
            topLeft:     { x: dstCorners.topLeft.x     - minX, y: dstCorners.topLeft.y     - minY },
            topRight:    { x: dstCorners.topRight.x    - minX, y: dstCorners.topRight.y    - minY },
            bottomLeft:  { x: dstCorners.bottomLeft.x  - minX, y: dstCorners.bottomLeft.y  - minY },
            bottomRight: { x: dstCorners.bottomRight.x - minX, y: dstCorners.bottomRight.y - minY },
        };

        const divisions = 8;
        for (let row = 0; row < divisions; row++) {
            for (let col = 0; col < divisions; col++) {
                const u0 = col / divisions, u1 = (col + 1) / divisions;
                const v0 = row / divisions, v1 = (row + 1) / divisions;
                const sx0 = u0 * imgW, sx1 = u1 * imgW, sy0 = v0 * imgH, sy1 = v1 * imgH;
                const d00 = bilinearInterp(localDst, u0, v0);
                const d10 = bilinearInterp(localDst, u1, v0);
                const d01 = bilinearInterp(localDst, u0, v1);
                const d11 = bilinearInterp(localDst, u1, v1);
                drawTexturedTriangle(offCtx, img, sx0, sy0, sx1, sy0, sx0, sy1, d00.x, d00.y, d10.x, d10.y, d01.x, d01.y);
                drawTexturedTriangle(offCtx, img, sx1, sy0, sx1, sy1, sx0, sy1, d10.x, d10.y, d11.x, d11.y, d01.x, d01.y);
            }
        }

        if (feather) applyEdgeFeathering(offCtx, localDst);

        ctx.save();
        ctx.globalAlpha = alpha || 1.0;
        ctx.drawImage(offCanvas, minX, minY);
        ctx.restore();
    }

    function applyEdgeFeathering(ctx, corners) {
        const featherSize = 12;
        ctx.save();
        ctx.globalCompositeOperation = 'destination-out';
        const edges = [
            { p1: corners.topLeft, p2: corners.topRight, inX: 0, inY: 1 },
            { p1: corners.topRight, p2: corners.bottomRight, inX: -1, inY: 0 },
            { p1: corners.bottomRight, p2: corners.bottomLeft, inX: 0, inY: -1 },
            { p1: corners.bottomLeft, p2: corners.topLeft, inX: 1, inY: 0 },
        ];
        edges.forEach(edge => {
            const mx = (edge.p1.x + edge.p2.x) / 2;
            const my = (edge.p1.y + edge.p2.y) / 2;
            const grad = ctx.createLinearGradient(
                mx - edge.inX * featherSize * 1.5, my - edge.inY * featherSize * 1.5,
                mx + edge.inX * featherSize * 0.5, my + edge.inY * featherSize * 0.5,
            );
            grad.addColorStop(0, 'rgba(0,0,0,0.8)');
            grad.addColorStop(0.5, 'rgba(0,0,0,0.3)');
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.moveTo(edge.p1.x - edge.inX * featherSize, edge.p1.y - edge.inY * featherSize);
            ctx.lineTo(edge.p2.x - edge.inX * featherSize, edge.p2.y - edge.inY * featherSize);
            ctx.lineTo(edge.p2.x + edge.inX * featherSize * 0.3, edge.p2.y + edge.inY * featherSize * 0.3);
            ctx.lineTo(edge.p1.x + edge.inX * featherSize * 0.3, edge.p1.y + edge.inY * featherSize * 0.3);
            ctx.closePath();
            ctx.fill();
        });
        ctx.restore();
    }

    function drawSimpleGarment(ctx, img, corners, alpha) {
        const minX = Math.min(corners.topLeft.x, corners.bottomLeft.x);
        const maxX = Math.max(corners.topRight.x, corners.bottomRight.x);
        const minY = Math.min(corners.topLeft.y, corners.topRight.y);
        const maxY = Math.max(corners.bottomLeft.y, corners.bottomRight.y);
        const w = maxX - minX, h = maxY - minY;
        if (w < 50 || h < 50) return;
        ctx.save();
        ctx.globalAlpha = alpha || 0.9;
        ctx.drawImage(img, minX, minY, w, h);
        ctx.restore();
    }

    return {
        smoothLandmark,
        resetSmoothing,
        calculateShirtControlPoints,
        calculatePantsControlPoints,
        bilinearInterp,
        drawTexturedTriangle,
        drawPerspectiveWarpedGarment,
        drawSimpleGarment,
    };
})();
