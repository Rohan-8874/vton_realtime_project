# Virtual Try-On (FastAPI)

Real-time virtual garment try-on using webcam, pose detection (MediaPipe), and perspective warping — all in-browser.

## Project Structure

```
backend/
├── app/
│   ├── __init__.py
│   ├── main.py                 # FastAPI application entry point
│   ├── config.py               # App settings & configuration
│   ├── api/
│   │   ├── __init__.py
│   │   └── routes.py           # REST API routes (brands, products, images)
│   ├── websocket/
│   │   ├── __init__.py
│   │   └── manager.py          # WebSocket connection manager
│   ├── services/
│   │   ├── __init__.py
│   │   └── image_service.py    # Image upload, storage & retrieval
│   ├── static/
│   │   ├── css/style.css
│   │   ├── js/
│   │   │   ├── app.js                  # Main application logic
│   │   │   ├── websocket-client.js     # WebSocket client
│   │   │   ├── pose-detection.js       # MediaPipe pose detection
│   │   │   ├── garment-fitter.js       # Garment fitting engine
│   │   │   ├── garment-rotation.js     # Rotation & perspective
│   │   │   ├── orientation-logic.js    # Body orientation tracking
│   │   │   └── fit-config.js           # Fitting configuration
│   │   ├── models/                     # MediaPipe model files
│   │   └── products/                   # Product garment images
│   └── templates/
│       └── index.html          # Main HTML template
├── uploads/                    # Uploaded images (unique ID per session)
├── requirements.txt
└── README.md
```

## Setup

```bash
cd backend
pip install -r requirements.txt
uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
```

Open http://localhost:8000 in your browser.

## Image Upload

- Images are uploaded via the frontend (REST or WebSocket)
- Each upload session gets a **unique ID**
- Angles supported: `front`, `left-45`, `right-45`
- If a file for that unique ID already exists, the stored file is returned instead of re-uploading

## WebSocket

- Real-time communication for pose data and garment state
- Endpoint: `ws://localhost:8000/ws/{client_id}`
