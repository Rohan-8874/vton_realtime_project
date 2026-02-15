import json
import base64
import os
from typing import Dict
from pathlib import Path

from fastapi import APIRouter, WebSocket, WebSocketDisconnect

from app.config import settings
from app.services.image_service import ImageService, ANGLE_SUBFOLDER

router = APIRouter()

image_service = ImageService()


class ConnectionManager:
    """Manages WebSocket connections for real-time communication."""

    def __init__(self):
        self.active_connections: Dict[str, WebSocket] = {}

    async def connect(self, websocket: WebSocket, client_id: str):
        await websocket.accept()
        self.active_connections[client_id] = websocket
        print(f"[WS] Client connected: {client_id} (total: {len(self.active_connections)})")

    def disconnect(self, client_id: str):
        self.active_connections.pop(client_id, None)
        print(f"[WS] Client disconnected: {client_id} (total: {len(self.active_connections)})")

    async def send_json(self, client_id: str, data: dict):
        ws = self.active_connections.get(client_id)
        if ws:
            await ws.send_json(data)

    async def broadcast(self, data: dict):
        for ws in self.active_connections.values():
            await ws.send_json(data)


manager = ConnectionManager()


@router.websocket("/ws/{client_id}")
async def websocket_endpoint(websocket: WebSocket, client_id: str):
    """
    WebSocket endpoint for real-time communication.

    Messages the client can send:
    - {"type": "upload_image", "unique_id": "...", "angle": "front|left-45|right-45", "data": "<base64>", "filename": "..."}
    - {"type": "get_images", "unique_id": "..."}
    - {"type": "ping"}

    Messages the server sends back:
    - {"type": "upload_result", "status": "uploaded|duplicate", "unique_id": "...", "angle": "...", "url": "...", "hash": "..."}
    - {"type": "images_list", "unique_id": "...", "images": {...}}
    - {"type": "pong"}
    - {"type": "error", "message": "..."}
    """
    await manager.connect(websocket, client_id)

    try:
        while True:
            raw = await websocket.receive_text()
            try:
                message = json.loads(raw)
            except json.JSONDecodeError:
                await manager.send_json(client_id, {
                    "type": "error",
                    "message": "Invalid JSON",
                })
                continue

            msg_type = message.get("type", "")

            # ---- Ping / Pong ----
            if msg_type == "ping":
                await manager.send_json(client_id, {"type": "pong"})

            # ---- Upload image via WebSocket (base64) ----
            elif msg_type == "upload_image":
                unique_id = message.get("unique_id", "")
                angle = message.get("angle", "front")
                b64_data = message.get("data", "")
                filename = message.get("filename", "image.png")

                if not unique_id:
                    await manager.send_json(client_id, {
                        "type": "error",
                        "message": "unique_id is required",
                    })
                    continue

                if angle not in settings.IMAGE_ANGLES:
                    await manager.send_json(client_id, {
                        "type": "error",
                        "message": f"Invalid angle. Must be one of: {settings.IMAGE_ANGLES}",
                    })
                    continue

                try:
                    # Handle data URI prefix if present
                    if "," in b64_data:
                        b64_data = b64_data.split(",", 1)[1]

                    image_bytes = base64.b64decode(b64_data)

                    ext = Path(filename).suffix.lower() or ".png"
                    if ext not in settings.ALLOWED_EXTENSIONS:
                        ext = ".png"

                    # Use image service with dHash dedup
                    saved_path, is_duplicate = image_service.save_image_bytes(
                        image_bytes, unique_id, angle, ext
                    )

                    subfolder_name = ANGLE_SUBFOLDER.get(angle, angle)
                    url = f"/uploads/{unique_id}/{subfolder_name}/{saved_path.name}"

                    await manager.send_json(client_id, {
                        "type": "upload_result",
                        "status": "duplicate" if is_duplicate else "uploaded",
                        "unique_id": unique_id,
                        "angle": angle,
                        "url": url,
                        "hash": saved_path.stem.split("_")[0],
                    })

                except Exception as e:
                    await manager.send_json(client_id, {
                        "type": "error",
                        "message": f"Upload failed: {str(e)}",
                    })

            # ---- Get images for a unique_id ----
            elif msg_type == "get_images":
                unique_id = message.get("unique_id", "")
                if not unique_id:
                    await manager.send_json(client_id, {
                        "type": "error",
                        "message": "unique_id is required",
                    })
                    continue

                images = image_service.get_all_images(unique_id)
                await manager.send_json(client_id, {
                    "type": "images_list",
                    "unique_id": unique_id,
                    "images": images,
                })

            else:
                await manager.send_json(client_id, {
                    "type": "error",
                    "message": f"Unknown message type: {msg_type}",
                })

    except WebSocketDisconnect:
        manager.disconnect(client_id)
