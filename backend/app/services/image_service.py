import os
import shutil
import time
from io import BytesIO
from pathlib import Path
from typing import Optional, Tuple

from fastapi import UploadFile, HTTPException
from PIL import Image

from app.config import settings


# Angle name → subfolder mapping
ANGLE_SUBFOLDER = {
    "front": "front",
    "left-45": "left45",
    "right-45": "right45",
}


class ImageService:
    """
    Handles image upload, storage, and retrieval with perceptual hashing (dHash)
    for deduplication.

    Storage layout:
        uploads/<unique_id>/<subfolder>/<hash>_<timestamp>.<ext>
        e.g. uploads/abc123/front/a1b2c3d4e5f6_1719000000.png
    """

    DHASH_SIZE = 8  # produces a 64-bit hash (8×(8+1) grid → 64 diffs)

    def __init__(self):
        self.upload_dir = settings.UPLOAD_DIR

    # ------------------------------------------------------------------
    #  Perceptual hashing (dHash)
    # ------------------------------------------------------------------

    @staticmethod
    def compute_dhash(image_bytes: bytes, hash_size: int = 8) -> str:
        """
        Compute a difference hash (dHash) for the given image bytes.
        Returns a hex string representing the perceptual hash.
        """
        img = Image.open(BytesIO(image_bytes)).convert("L")
        img = img.resize((hash_size + 1, hash_size), Image.LANCZOS)
        pixels = list(img.getdata())

        diff = []
        for row in range(hash_size):
            for col in range(hash_size):
                left = pixels[row * (hash_size + 1) + col]
                right = pixels[row * (hash_size + 1) + col + 1]
                diff.append(1 if left > right else 0)

        # Convert bit list to hex string
        hash_int = 0
        for bit in diff:
            hash_int = (hash_int << 1) | bit
        return format(hash_int, f"0{hash_size * hash_size // 4}x")

    @staticmethod
    def hamming_distance(hash1: str, hash2: str) -> int:
        """Calculate the Hamming distance between two hex hash strings."""
        val1 = int(hash1, 16)
        val2 = int(hash2, 16)
        xor = val1 ^ val2
        return bin(xor).count("1")

    # ------------------------------------------------------------------
    #  Subfolder helpers
    # ------------------------------------------------------------------

    def _get_subfolder(self, unique_id: str, angle: str) -> Path:
        """Get the subfolder path: uploads/<unique_id>/<subfolder>/"""
        subfolder_name = ANGLE_SUBFOLDER.get(angle, angle)
        return self.upload_dir / unique_id / subfolder_name

    def _find_duplicate(self, subfolder: Path, new_hash: str, threshold: int = 0) -> Optional[Path]:
        """
        Search *subfolder* for an existing file whose filename starts with
        a hash that is within *threshold* Hamming distance of *new_hash*.
        Returns the Path of the duplicate if found, else None.
        """
        if not subfolder.exists():
            return None
        for file in subfolder.iterdir():
            if not file.is_file():
                continue
            existing_hash = file.stem.split("_")[0]
            if len(existing_hash) != len(new_hash):
                continue
            if self.hamming_distance(existing_hash, new_hash) <= threshold:
                return file
        return None

    def _make_filename(self, dhash: str, ext: str) -> str:
        """Generate a unique filename: <hash>_<timestamp>.<ext>"""
        ts = int(time.time() * 1000)
        return f"{dhash}_{ts}{ext}"

    # ------------------------------------------------------------------
    #  Save (from bytes)
    # ------------------------------------------------------------------

    def save_image_bytes(
        self,
        image_bytes: bytes,
        unique_id: str,
        angle: str,
        ext: str = ".png",
        threshold: int = 0,
    ) -> Tuple[Path, bool]:
        """
        Deduplicate and save raw image bytes.

        Returns (saved_path, is_duplicate).
        - If a perceptually identical image already exists, returns its path
          with is_duplicate=True (no new file written).
        - Otherwise writes a new file and returns is_duplicate=False.
        """
        dhash = self.compute_dhash(image_bytes)
        subfolder = self._get_subfolder(unique_id, angle)

        existing = self._find_duplicate(subfolder, dhash, threshold)
        if existing:
            return existing, True

        os.makedirs(subfolder, exist_ok=True)
        filename = self._make_filename(dhash, ext)
        file_path = subfolder / filename

        with open(file_path, "wb") as f:
            f.write(image_bytes)

        return file_path, True if existing else False

    # ------------------------------------------------------------------
    #  Save (from UploadFile — REST endpoint)
    # ------------------------------------------------------------------

    async def save_image(
        self, file: UploadFile, unique_id: str, angle: str
    ) -> Tuple[Path, bool]:
        """
        Save an uploaded image file with dHash deduplication.
        Returns (saved_path, is_duplicate).
        """
        ext = Path(file.filename).suffix.lower() if file.filename else ".png"
        if ext not in settings.ALLOWED_EXTENSIONS:
            raise HTTPException(
                status_code=400,
                detail=f"File type '{ext}' not allowed. Use: {settings.ALLOWED_EXTENSIONS}",
            )

        contents = await file.read()
        if len(contents) > settings.MAX_IMAGE_SIZE:
            raise HTTPException(
                status_code=400,
                detail=f"File too large. Max size: {settings.MAX_IMAGE_SIZE // (1024*1024)}MB",
            )

        # Validate it's a real image
        try:
            img = Image.open(BytesIO(contents))
            img.verify()
        except Exception:
            raise HTTPException(status_code=400, detail="Invalid image file")

        return self.save_image_bytes(contents, unique_id, angle, ext)

    # ------------------------------------------------------------------
    #  Retrieval
    # ------------------------------------------------------------------

    def get_image_path(self, unique_id: str, angle: str) -> Optional[Path]:
        """Return the first image found in the angle subfolder, or None."""
        subfolder = self._get_subfolder(unique_id, angle)
        if not subfolder.exists():
            return None
        for file in sorted(subfolder.iterdir()):
            if file.is_file() and file.suffix.lower() in settings.ALLOWED_EXTENSIONS:
                return file
        return None

    def get_all_images(self, unique_id: str) -> dict:
        """
        Get all stored images for a unique_id.
        Returns a dict of {angle: url} for each available angle.
        """
        result = {}
        for angle in settings.IMAGE_ANGLES:
            path = self.get_image_path(unique_id, angle)
            if path:
                subfolder_name = ANGLE_SUBFOLDER.get(angle, angle)
                result[angle] = f"/uploads/{unique_id}/{subfolder_name}/{path.name}"
        return result

    def delete_images(self, unique_id: str) -> bool:
        """Delete all images for a unique_id."""
        id_dir = self.upload_dir / unique_id
        if id_dir.exists():
            shutil.rmtree(id_dir)
            return True
        return False
