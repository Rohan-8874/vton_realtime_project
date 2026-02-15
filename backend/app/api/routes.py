from fastapi import APIRouter, Request, UploadFile, File, Form, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse

from app.config import settings
from app.services.image_service import ImageService, ANGLE_SUBFOLDER

router = APIRouter()
image_service = ImageService()


# ---------- Page routes ----------

@router.get("/", response_class=HTMLResponse)
async def index(request: Request):
    """Serve the main HTML page."""
    templates = request.app.state.templates
    return templates.TemplateResponse("index.html", {"request": request})


# ---------- Brand / Product API (mock data) ----------

MOCK_BRANDS = [
    {"id": 1, "name": "Yellow", "logo_url": "/static/brands/yellow.png", "is_active": True},
    {"id": 2, "name": "Apex", "logo_url": "/static/brands/apex.png", "is_active": True},
    {"id": 3, "name": "Aarong", "logo_url": "/static/brands/aarong.png", "is_active": True},
    {"id": 4, "name": "Richman", "logo_url": "/static/brands/richman.png", "is_active": True},
]

MOCK_PRODUCTS = {
    1: [
        {"id": 101, "name": "Yellow Polo Shirt", "image_url": "/static/products/shirt.png", "brand_id": 1, "type": "SHIRT"},
        {"id": 102, "name": "Yellow Casual Tee", "image_url": "/static/products/shirt.png", "brand_id": 1, "type": "SHIRT"},
        {"id": 103, "name": "Yellow Formal Shirt", "image_url": "/static/products/shirt.png", "brand_id": 1, "type": "SHIRT"},
        {"id": 104, "name": "Yellow Slim Chinos", "image_url": "/static/products/pants.png", "brand_id": 1, "type": "PANTS"},
    ],
    2: [
        {"id": 201, "name": "Apex Sports Jersey", "image_url": "/static/products/shirt.png", "brand_id": 2, "type": "SHIRT"},
        {"id": 202, "name": "Apex Running Tee", "image_url": "/static/products/shirt.png", "brand_id": 2, "type": "SHIRT"},
        {"id": 203, "name": "Apex Track Pants", "image_url": "/static/products/pants.png", "brand_id": 2, "type": "PANTS"},
    ],
    3: [
        {"id": 301, "name": "Aarong Panjabi", "image_url": "/static/products/shirt.png", "brand_id": 3, "type": "SHIRT"},
        {"id": 302, "name": "Aarong Kurta", "image_url": "/static/products/shirt.png", "brand_id": 3, "type": "SHIRT"},
    ],
    4: [
        {"id": 401, "name": "Richman Blazer", "image_url": "/static/products/shirt.png", "brand_id": 4, "type": "SHIRT"},
        {"id": 402, "name": "Richman Suit", "image_url": "/static/products/shirt.png", "brand_id": 4, "type": "SHIRT"},
    ],
}


@router.get("/api/brands")
async def get_brands():
    """Return list of brands."""
    return JSONResponse(content=MOCK_BRANDS)


@router.get("/api/products")
async def get_products(brand_id: int = 0):
    """Return products filtered by brand."""
    products = MOCK_PRODUCTS.get(brand_id, [])
    return JSONResponse(content=products)


# ---------- Image upload / retrieval ----------

@router.post("/api/images/upload")
async def upload_image(
    file: UploadFile = File(...),
    unique_id: str = Form(...),
    angle: str = Form("front"),
):
    """
    Upload a garment image for a given unique_id and angle.
    Angles: front, left-45, right-45
    Uses perceptual hashing (dHash) for deduplication.
    """
    if angle not in settings.IMAGE_ANGLES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid angle '{angle}'. Must be one of: {settings.IMAGE_ANGLES}",
        )

    saved_path, is_duplicate = await image_service.save_image(file, unique_id, angle)
    subfolder_name = ANGLE_SUBFOLDER.get(angle, angle)
    url = f"/uploads/{unique_id}/{subfolder_name}/{saved_path.name}"

    return JSONResponse(content={
        "status": "duplicate" if is_duplicate else "uploaded",
        "unique_id": unique_id,
        "angle": angle,
        "url": url,
        "hash": saved_path.stem.split("_")[0],
    })


@router.get("/api/images/{unique_id}")
async def get_images(unique_id: str):
    """
    Get all stored images for a unique_id.
    Returns URLs for each angle that has been uploaded.
    """
    images = image_service.get_all_images(unique_id)
    if not images:
        raise HTTPException(status_code=404, detail="No images found for this ID")
    return JSONResponse(content={
        "unique_id": unique_id,
        "images": images,
    })


@router.get("/api/images/{unique_id}/{angle}")
async def get_image_by_angle(unique_id: str, angle: str):
    """
    Get a specific image by unique_id and angle.
    If the file exists, returns its URL; otherwise 404.
    """
    if angle not in settings.IMAGE_ANGLES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid angle '{angle}'. Must be one of: {settings.IMAGE_ANGLES}",
        )

    path = image_service.get_image_path(unique_id, angle)
    if not path:
        raise HTTPException(status_code=404, detail="Image not found")

    subfolder_name = ANGLE_SUBFOLDER.get(angle, angle)
    return JSONResponse(content={
        "unique_id": unique_id,
        "angle": angle,
        "url": f"/uploads/{unique_id}/{subfolder_name}/{path.name}",
    })
