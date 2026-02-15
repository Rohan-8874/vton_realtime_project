/**
 * WebSocket Client
 *
 * Manages a persistent WebSocket connection to the FastAPI server.
 * Supports image upload via base64 and retrieving stored images.
 */

// eslint-disable-next-line no-unused-vars
const WsClient = (() => {

    let socket = null;
    let clientId = null;
    let reconnectTimer = null;
    const listeners = {};   // type → [callback]

    function generateId() {
        return 'client_' + Math.random().toString(36).substr(2, 9) + '_' + Date.now();
    }

    function connect() {
        clientId = generateId();
        const proto = location.protocol === 'https:' ? 'wss' : 'ws';
        const url = `${proto}://${location.host}/ws/${clientId}`;
        console.log('[WS] Connecting:', url);

        socket = new WebSocket(url);

        socket.onopen = () => {
            console.log('[WS] Connected as', clientId);
            emit('open', { clientId });
        };

        socket.onmessage = (event) => {
            try {
                const data = JSON.parse(event.data);
                emit(data.type, data);
            } catch (e) {
                console.warn('[WS] Non-JSON message:', event.data);
            }
        };

        socket.onclose = () => {
            console.log('[WS] Disconnected');
            emit('close', {});
            scheduleReconnect();
        };

        socket.onerror = (err) => {
            console.error('[WS] Error:', err);
            emit('error', { error: err });
        };
    }

    function scheduleReconnect() {
        if (reconnectTimer) return;
        reconnectTimer = setTimeout(() => {
            reconnectTimer = null;
            connect();
        }, 3000);
    }

    function send(data) {
        if (socket && socket.readyState === WebSocket.OPEN) {
            socket.send(JSON.stringify(data));
            console.log('[WS] Sent:', data);
        } else {
            console.warn('[WS] Not connected, cannot send');
        }
    }

    /* ---- Public helpers ---- */

    function uploadImage(uniqueId, angle, base64Data, filename) {
        send({
            type: 'upload_image',
            unique_id: uniqueId,
            angle: angle,
            data: base64Data,
            filename: filename || 'image.png',
        });
    }

    function getImages(uniqueId) {
        send({ type: 'get_images', unique_id: uniqueId });
    }

    function ping() { send({ type: 'ping' }); }

    /* ---- Event emitter ---- */

    function on(type, fn) {
        if (!listeners[type]) listeners[type] = [];
        listeners[type].push(fn);
    }

    function emit(type, data) {
        (listeners[type] || []).forEach(fn => fn(data));
    }

    return { connect, send, uploadImage, getImages, ping, on };
})();
