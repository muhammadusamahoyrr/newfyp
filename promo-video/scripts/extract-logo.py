from PIL import Image
import numpy as np

# Use frontend/public/logo-mark.png which ALREADY has crisp outer alpha & solid shield geometry
im = Image.open("frontend/public/logo-mark.png").convert("RGBA")
a = np.array(im, dtype=np.float32)

rgb = a[:, :, :3]
alpha = a[:, :, 3] / 255.0

# Inside the shield, pure white pixels (near 255,255,255 with low saturation) are background halo!
mx = rgb.max(axis=2)
mn = rgb.min(axis=2)
sat = np.where(mx > 0, (mx - mn) / mx, 0)
lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

# Remove near-white desaturated pixels cleanly while keeping 100% of metallic shield + scales
is_white = np.clip((lum - 210.0) / 36.0, 0.0, 1.0) * np.clip(1.0 - sat / 0.14, 0.0, 1.0)
clean_alpha = np.clip(alpha * (1.0 - is_white), 0.0, 1.0)

# Grade solidly to rich luminous emerald-turquoise matching the dark promo theme
lum_norm = np.clip(lum / 210.0, 0.0, 1.0)
out = np.zeros_like(a)
out[:, :, 0] = np.clip(40 + 180 * lum_norm, 0, 255)
out[:, :, 1] = np.clip(215 + 40 * lum_norm, 0, 255)
out[:, :, 2] = np.clip(175 + 75 * lum_norm, 0, 255)
out[:, :, 3] = np.clip(clean_alpha * 255, 0, 255)

Image.fromarray(out.astype(np.uint8), "RGBA").save("promo-video/public/brand/logo-mark-dark.png")
print("solid razor-sharp logo-mark-dark.png saved!", im.size)
