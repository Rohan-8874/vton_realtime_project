/**
 * Main Application (ES module)
 *
 * Wires up the webcam, pose detection, garment rendering,
 * sidebar UI (brands, products), image upload, and WebSocket.
 */

const API = '/api';

/* ---- DOM refs ---- */
const webcam         = document.getElementById('webcam');
const poseCanvas     = document.getElementById('pose-canvas');
const overlayCanvas  = document.getElementById('overlay-canvas');
const aiStatusEl     = document.getElementById('ai-status');
const stepPrompt     = document.getElementById('step-prompt');

/* ---- State ---- */
let selectedBrand  = null;
let selectedShirt  = null;
let selectedPants  = null;
let layeringOrder  = 'shirt-on-top';
let showDebug      = false;
let useRotation    = true;
let rotationState  = null;
let currentShirtAngle = 'front';

let shirtImage     = null;
let pantsImage     = null;
let shirtRotationCache = {};  // key → HTMLImageElement

let fps = 0, frameCount = 0, lastFpsTime = performance.now();

/* ============================================================
   1. Webcam
   ============================================================ */

async function startCamera() {
    const errorDiv = document.getElementById('camera-error');
    const errorHint = document.getElementById('camera-error-hint');

    // Check secure context (camera requires https or localhost)
    if (!window.isSecureContext) {
        console.error('Camera requires a secure context (HTTPS or localhost)');
        errorDiv.classList.remove('hidden');
        errorHint.textContent = 'Camera requires HTTPS or localhost. Current URL is not secure.';
        aiStatusEl.textContent = 'Camera: Insecure';
        aiStatusEl.className = 'ai-status inactive';
        return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        console.error('getUserMedia not supported');
        errorDiv.classList.remove('hidden');
        errorHint.textContent = 'Your browser does not support camera access.';
        aiStatusEl.textContent = 'Camera: Unsupported';
        aiStatusEl.className = 'ai-status inactive';
        return;
    }

    try {
        const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
        });
        webcam.srcObject = stream;
        await webcam.play();
        syncCanvasSize();
        console.log('[Camera] Started successfully');
    } catch (err) {
        console.error('Camera error:', err);
        errorDiv.classList.remove('hidden');
        if (err.name === 'NotAllowedError') {
            errorHint.textContent = 'Camera permission denied. Please allow camera access and reload.';
        } else if (err.name === 'NotFoundError') {
            errorHint.textContent = 'No camera found. Please connect a camera.';
        } else if (err.name === 'NotReadableError') {
            errorHint.textContent = 'Camera is in use by another application.';
        } else {
            errorHint.textContent = err.message || 'Unknown camera error';
        }
        aiStatusEl.textContent = 'Camera denied';
        aiStatusEl.className = 'ai-status inactive';
    }
}

function syncCanvasSize() {
    if (webcam.videoWidth) {
        poseCanvas.width = overlayCanvas.width = webcam.videoWidth;
        poseCanvas.height = overlayCanvas.height = webcam.videoHeight;
    }
}

/* ============================================================
   2. Pose detection callbacks
   ============================================================ */

function onPoseStatus(status, msg) {
    if (status === 'ready') {
        aiStatusEl.textContent = 'AI: Ready';
        aiStatusEl.className = 'ai-status inactive';
        window.PoseDetection.startDetection(webcam, poseCanvas);
    } else if (status === 'error') {
        aiStatusEl.textContent = 'AI: Error - ' + msg;
        aiStatusEl.className = 'ai-status inactive';
    }
}

function onPoseResult(result) {
    renderOverlay(result);
}

/* ============================================================
   3. Overlay rendering loop
   ============================================================ */

function renderOverlay(result) {
    const ctx = overlayCanvas.getContext('2d');
    if (!ctx) return;

    // FPS
    frameCount++;
    const now = performance.now();
    if (now - lastFpsTime >= 1000) {
        fps = frameCount; frameCount = 0; lastFpsTime = now;
        const el = document.getElementById('fps-counter');
        if (el) el.textContent = fps;
    }

    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    const hasShirtLM = selectedShirt && result?.landmarks?.leftShoulder;
    const hasPantsLM = selectedPants && result?.landmarks?.leftHip &&
        (result?.landmarks?.leftAnkle || result?.landmarks?.leftKnee);
    const hasLandmarks = hasShirtLM || hasPantsLM;

    // AI status
    if (!result) {
        aiStatusEl.textContent = 'AI: Inactive';
        aiStatusEl.className = 'ai-status inactive';
        stepPrompt.classList.remove('hidden');
        return;
    }
    if (hasLandmarks) {
        aiStatusEl.textContent = 'AI: Active';
        aiStatusEl.className = 'ai-status active';
        stepPrompt.classList.add('hidden');
    } else {
        aiStatusEl.textContent = 'AI: No Body';
        aiStatusEl.className = 'ai-status inactive';
        stepPrompt.classList.remove('hidden');
        return;
    }

    const W = overlayCanvas.width, H = overlayCanvas.height;

    // Rotation state
    if (result.worldLandmarks?.leftShoulder && result.worldLandmarks?.rightShoulder) {
        const angle = OrientationLogic.calculateTorsoAngle(
            result.worldLandmarks.leftShoulder,
            result.worldLandmarks.rightShoulder,
        );
        const newRS = OrientationLogic.getRotationState(angle);
        if (!rotationState || newRS.angle !== rotationState.angle || newRS.direction !== rotationState.direction) {
            rotationState = newRS;
        }
        const newAngle = OrientationLogic.getShirtAngleType(newRS.rawAngle, currentShirtAngle);
        if (newAngle !== currentShirtAngle) currentShirtAngle = newAngle;
    }

    // Choose shirt image for current angle
    const activeShirt = getActiveShirtImage();

    // Control points
    const shirtCP = (selectedShirt && activeShirt)
        ? GarmentFitter.calculateShirtControlPoints(result.landmarks, W, H) : null;
    const pantsCP = (selectedPants && pantsImage)
        ? GarmentFitter.calculatePantsControlPoints(result.landmarks, W, H) : null;

    // Draw in layer order
    const drawGarment = (img, cp, type) => {
        if (!cp) return;
        if (useRotation) {
            GarmentRotation.drawRotatedGarment(ctx, img, cp, rotationState, 12, 1.0, type);
        } else {
            GarmentFitter.drawSimpleGarment(ctx, img, cp, 1.0);
        }
        if (showDebug) drawDebugQuad(ctx, cp, type === 'pants' ? '#FF00FF' : '#00FFFF');
    };

    if (layeringOrder === 'shirt-on-top') {
        if (pantsImage && pantsCP) drawGarment(pantsImage, pantsCP, 'pants');
        if (activeShirt && shirtCP) drawGarment(activeShirt, shirtCP, 'shirt');
    } else {
        if (activeShirt && shirtCP) drawGarment(activeShirt, shirtCP, 'shirt');
        if (pantsImage && pantsCP) drawGarment(pantsImage, pantsCP, 'pants');
    }

    if (showDebug) drawLandmarkDots(ctx, result.landmarks, W, H);

    // Debug panel
    updateDebugPanel(result);
}

function getActiveShirtImage() {
    if (!shirtImage) return null;
    if (!useRotation || Object.keys(shirtRotationCache).length === 0) return shirtImage;
    const map = { 'front': 'front', 'left-45': 'left45', 'right-45': 'right45', 'left-90': 'left90', 'right-90': 'right90' };
    return shirtRotationCache[map[currentShirtAngle]] || shirtImage;
}

function drawDebugQuad(ctx, cp, color) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 4]);
    ctx.beginPath();
    ctx.moveTo(cp.topLeft.x, cp.topLeft.y);
    ctx.lineTo(cp.topRight.x, cp.topRight.y);
    ctx.lineTo(cp.bottomRight.x, cp.bottomRight.y);
    ctx.lineTo(cp.bottomLeft.x, cp.bottomLeft.y);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
}

function drawLandmarkDots(ctx, lm, W, H) {
    const pts = [
        { p: lm.leftShoulder, l: 'LS', c: '#0F0' }, { p: lm.rightShoulder, l: 'RS', c: '#0F0' },
        { p: lm.leftHip, l: 'LH', c: '#FF0' }, { p: lm.rightHip, l: 'RH', c: '#FF0' },
        { p: lm.leftAnkle, l: 'LA', c: '#F0F' }, { p: lm.rightAnkle, l: 'RA', c: '#F0F' },
    ];
    pts.forEach(({ p, l, c }) => {
        if (!p) return;
        const x = p.x * W, y = p.y * H;
        ctx.beginPath(); ctx.arc(x, y, 8, 0, Math.PI * 2); ctx.fillStyle = c; ctx.fill();
        ctx.strokeStyle = '#FFF'; ctx.lineWidth = 2; ctx.stroke();
        ctx.fillStyle = '#FFF'; ctx.font = 'bold 12px sans-serif'; ctx.fillText(l, x + 12, y + 4);
    });
}

function updateDebugPanel(result) {
    const ds = document.getElementById('debug-shirt');
    const dp = document.getElementById('debug-pants');
    const dt = document.getElementById('debug-tracking');
    const dr = document.getElementById('debug-rotation');
    if (ds) ds.textContent = selectedShirt ? selectedShirt.name : 'None';
    if (dp) dp.textContent = selectedPants ? selectedPants.name : 'None';
    if (dt) dt.textContent = result ? '✅ Active' : '❌ None';
    if (dr) dr.textContent = rotationState ? GarmentRotation.getRotationDebugInfo(rotationState) : '-';
}

/* ============================================================
   4. Image loading helpers
   ============================================================ */

function loadImage(src) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error('Failed to load: ' + src));
        img.src = src;
    });
}

function getRotationPaths(baseUrl) {
    const dot = baseUrl.lastIndexOf('.');
    const base = dot > 0 ? baseUrl.substring(0, dot) : baseUrl;
    const ext  = dot > 0 ? baseUrl.substring(dot) : '.png';
    return {
        front:   baseUrl,
        left45:  `${base}-left-45${ext}`,
        right45: `${base}-right-45${ext}`,
        left90:  `${base}-left-90${ext}`,
        right90: `${base}-right-90${ext}`,
    };
}

async function loadShirtImages(url) {
    const paths = getRotationPaths(url);
    const cache = {};
    const loads = Object.entries(paths).map(async ([key, src]) => {
        try {
            cache[key] = await loadImage(src);
        } catch { /* variant not available */ }
    });
    await Promise.all(loads);
    shirtImage = cache.front || null;
    shirtRotationCache = cache;
}

/* ============================================================
   5. Sidebar — Brands & Products
   ============================================================ */

async function fetchBrands() {
    try {
        const res = await fetch(`${API}/brands`);
        return await res.json();
    } catch { return []; }
}

async function fetchProducts(brandId) {
    try {
        const res = await fetch(`${API}/products?brand_id=${brandId}`);
        return await res.json();
    } catch { return []; }
}

function renderBrands(brands) {
    const el = document.getElementById('brands-list');
    el.innerHTML = '';
    brands.forEach(brand => {
        const btn = document.createElement('button');
        btn.className = 'brand-btn' + (selectedBrand?.id === brand.id ? ' active' : '');
        btn.textContent = brand.name;
        btn.onclick = async () => {
            selectedBrand = brand;
            renderBrands(brands);
            const products = await fetchProducts(brand.id);
            renderProducts(products);
        };
        el.appendChild(btn);
    });
}

function renderProducts(products) {
    const grid = document.getElementById('products-grid');
    grid.innerHTML = '';
    if (!products.length) {
        grid.innerHTML = '<div class="placeholder-text">No products</div>';
        return;
    }
    products.forEach(prod => {
        const card = document.createElement('div');
        const isSel = (prod.type === 'SHIRT' && selectedShirt?.id === prod.id) ||
                      (prod.type === 'PANTS' && selectedPants?.id === prod.id);
        card.className = 'product-card' + (isSel ? ' selected' : '');
        card.innerHTML = `
            <img src="${prod.image_url}" alt="${prod.name}" onerror="this.src='/static/products/shirt.png'" />
            ${isSel ? '<span class="selected-badge">Selected</span>' : ''}
            <div class="product-name">${prod.name}</div>
            <div class="product-type">${prod.type === 'SHIRT' ? 'Shirt' : 'Pants'}</div>
        `;
        card.onclick = () => selectProduct(prod, products);
        grid.appendChild(card);
    });
    renderSelectedItems();
}

async function selectProduct(prod, allProducts) {
    if (prod.type === 'SHIRT') {
        if (selectedShirt?.id === prod.id) {
            selectedShirt = null; shirtImage = null; shirtRotationCache = {};
        } else {
            selectedShirt = prod;
            await loadShirtImages(prod.image_url);
        }
    } else if (prod.type === 'PANTS') {
        if (selectedPants?.id === prod.id) {
            selectedPants = null; pantsImage = null;
        } else {
            selectedPants = prod;
            try { pantsImage = await loadImage(prod.image_url); } catch { pantsImage = null; }
        }
    }
    OrientationLogic.resetAngleSmoothing();
    GarmentFitter.resetSmoothing();
    rotationState = null;
    renderProducts(allProducts);
}

function renderSelectedItems() {
    const el = document.getElementById('selected-items');
    el.innerHTML = '';
    [selectedShirt, selectedPants].forEach(item => {
        if (!item) return;
        const div = document.createElement('div');
        div.className = 'selected-item';
        div.innerHTML = `
            <div class="item-info">
                <img src="${item.image_url}" alt="${item.name}" />
                <span>${item.name}</span>
            </div>
            <button class="remove-btn" data-id="${item.id}" data-type="${item.type}">×</button>
        `;
        div.querySelector('.remove-btn').onclick = () => {
            if (item.type === 'SHIRT') { selectedShirt = null; shirtImage = null; shirtRotationCache = {}; }
            if (item.type === 'PANTS') { selectedPants = null; pantsImage = null; }
            renderSelectedItems();
        };
        el.appendChild(div);
    });
}

/* ============================================================
   7. Controls wiring
   ============================================================ */

function setupControls() {
    document.getElementById('btn-shirt-top').onclick = () => {
        layeringOrder = 'shirt-on-top';
        document.getElementById('btn-shirt-top').classList.add('active');
        document.getElementById('btn-pants-top').classList.remove('active');
    };
    document.getElementById('btn-pants-top').onclick = () => {
        layeringOrder = 'pants-on-top';
        document.getElementById('btn-pants-top').classList.add('active');
        document.getElementById('btn-shirt-top').classList.remove('active');
    };
    document.getElementById('btn-debug').onclick = () => {
        showDebug = !showDebug;
        document.getElementById('btn-debug').classList.toggle('active', showDebug);
        document.getElementById('debug-info').classList.toggle('hidden', !showDebug);
    };
    document.getElementById('btn-rotation').onclick = () => {
        useRotation = !useRotation;
        document.getElementById('btn-rotation').classList.toggle('active', useRotation);
    };

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === 'd' || e.key === 'D') document.getElementById('btn-debug').click();
        if (e.key === 'w' || e.key === 'W') document.getElementById('btn-rotation').click();
    });
}

/* ============================================================
   8. Boot
   ============================================================ */

async function boot() {
    setupControls();

    // WebSocket
    WsClient.connect();

    // Camera
    await startCamera();
    webcam.addEventListener('loadedmetadata', syncCanvasSize);

    // Brands
    const brands = await fetchBrands();
    renderBrands(brands);

    // Pose detection
    window.PoseDetection.setOnStatusChange(onPoseStatus);
    window.PoseDetection.setOnResult(onPoseResult);
    await window.PoseDetection.init();
}

boot().catch(console.error);
