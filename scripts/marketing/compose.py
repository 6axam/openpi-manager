#!/usr/bin/env python3
"""
Builds the marketing images in docs/ from raw screenshots in docs/screenshots/.

  pip install pillow numpy
  python3 scripts/marketing/compose.py

Outputs:
  docs/screenshots/framed/*.png   every screenshot in a phone frame
  docs/assets/hero.png            README banner (2400x1260)
  docs/assets/social-card.png     1280x640 link preview (GitHub / X / Reddit)
  docs/assets/features.png        collage of key screens
  docs/assets/dark-mode.png       light vs dark

Screenshots come from the built-in demo fleet (pimanager://demo-fleet).
"""
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
SHOTS = os.path.join(ROOT, 'docs', 'screenshots')
FRAMED = os.path.join(SHOTS, 'framed')
ASSETS = os.path.join(ROOT, 'docs', 'assets')
FONTS = os.path.join(ROOT, 'node_modules', '@expo-google-fonts', 'dm-sans')
BERRY = os.path.join(ROOT, 'assets', 'brand', 'berry.png')

CANVAS = (236, 237, 233)
INK = (14, 16, 14)
MUTED = (154, 158, 151)
BOARD = (15, 59, 43)
VIA = (44, 106, 80)
GOLD = (217, 180, 74)
GREEN = (34, 179, 94)


def font(weight: str, size: int) -> ImageFont.FreeTypeFont:
    name = {'regular': '400Regular', 'medium': '500Medium', 'semibold': '600SemiBold', 'bold': '700Bold'}[weight]
    return ImageFont.truetype(os.path.join(FONTS, name, f'DMSans_{name}.ttf'), size)


def rounded_mask(size, r):
    m = Image.new('L', size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, size[0] - 1, size[1] - 1), r, fill=255)
    return m


def phone(shot_path: str, width: int = 540) -> Image.Image:
    """Screenshot inside a slim black phone frame with a punch-hole camera and soft shadow."""
    shot = Image.open(shot_path).convert('RGB')
    sw = width
    sh = int(shot.height * sw / shot.width)
    shot = shot.resize((sw, sh), Image.LANCZOS)
    bezel = max(10, width // 42)
    fw, fh = sw + bezel * 2, sh + bezel * 2
    r_out = int(width * 0.115)
    r_in = r_out - bezel
    frame = Image.new('RGBA', (fw, fh), (0, 0, 0, 0))
    body = Image.new('RGBA', (fw, fh), (18, 18, 18, 255))
    frame.paste(body, (0, 0), rounded_mask((fw, fh), r_out))
    # subtle edge highlight
    ImageDraw.Draw(frame).rounded_rectangle((1, 1, fw - 2, fh - 2), r_out, outline=(60, 60, 60, 255), width=2)
    frame.paste(shot, (bezel, bezel), rounded_mask((sw, sh), r_in))
    cam = max(6, width // 60)
    cx, cy = fw // 2, bezel + int(sh * 0.012) + cam
    ImageDraw.Draw(frame).ellipse((cx - cam, cy - cam, cx + cam, cy + cam), fill=(8, 8, 8, 255))
    # shadow
    pad = width // 6
    out = Image.new('RGBA', (fw + pad * 2, fh + pad * 2), (0, 0, 0, 0))
    shadow = Image.new('RGBA', out.size, (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((pad, pad + width // 25, pad + fw, pad + fh + width // 25), r_out, fill=(30, 40, 30, 70))
    shadow = shadow.filter(ImageFilter.GaussianBlur(width // 18))
    out.alpha_composite(shadow)
    out.alpha_composite(frame, (pad, pad))
    return out


def dot_grid(img: Image.Image, color, gap=28, r=2, region=None):
    d = ImageDraw.Draw(img)
    x0, y0, x1, y1 = region or (0, 0, img.width, img.height)
    for y in range(y0 + gap // 2, y1, gap):
        for x in range(x0 + gap // 2, x1, gap):
            d.ellipse((x - r, y - r, x + r, y + r), fill=color)


def pins(img: Image.Image, x, y, n=10, rows=2, size=12, gap=7, color=GOLD):
    d = ImageDraw.Draw(img)
    for r in range(rows):
        for i in range(n):
            px, py = x + i * (size + gap), y + r * (size + gap)
            d.rounded_rectangle((px, py, px + size, py + size), 3, fill=color)


def board_panel(size, radius=60):
    """Dark PCB panel with vias and a gold pin header."""
    w, h = size
    panel = Image.new('RGBA', size, BOARD + (255,))
    dot_grid(panel, VIA, gap=30, r=2)
    d = ImageDraw.Draw(panel)
    d.line((0, int(h * 0.8), int(w * 0.4), int(h * 0.8)), fill=(20, 80, 57), width=4)
    d.line((int(w * 0.4), int(h * 0.8), int(w * 0.47), int(h * 0.92)), fill=(20, 80, 57), width=4)
    d.line((int(w * 0.47), int(h * 0.92), w, int(h * 0.92)), fill=(20, 80, 57), width=4)
    out = Image.new('RGBA', size, (0, 0, 0, 0))
    out.paste(panel, (0, 0), rounded_mask(size, radius))
    return out


def chip(draw: ImageDraw.ImageDraw, x, y, text, f, fg, bg, pad=(22, 12), led=None):
    tw = draw.textlength(text, font=f)
    h = f.size + pad[1] * 2
    extra = 26 if led else 0
    draw.rounded_rectangle((x, y, x + tw + pad[0] * 2 + extra, y + h), h // 2, fill=bg)
    if led:
        cy = y + h // 2
        draw.ellipse((x + pad[0] - 2, cy - 7, x + pad[0] + 12, cy + 7), fill=led)
    draw.text((x + pad[0] + extra, y + pad[1] - f.size * 0.12), text, font=f, fill=fg)
    return x + tw + pad[0] * 2 + extra


def frame_all():
    os.makedirs(FRAMED, exist_ok=True)
    for name in sorted(os.listdir(SHOTS)):
        if not name.endswith('.png'):
            continue
        phone(os.path.join(SHOTS, name), 600).save(os.path.join(FRAMED, name))
    print('framed', len(os.listdir(FRAMED)))


def hero():
    W, H = 2400, 1260
    img = Image.new('RGBA', (W, H), CANVAS + (255,))
    dot_grid(img, (222, 224, 218), gap=34, r=2)
    d = ImageDraw.Draw(img)
    # left copy
    berry = Image.open(BERRY).convert('RGBA')
    bh = 120
    berry = berry.resize((int(berry.width * bh / berry.height), bh), Image.LANCZOS)
    img.alpha_composite(berry, (130, 170))
    d.text((130 + berry.width + 28, 192), 'OpenPi Manager', font=font('semibold', 52), fill=INK)
    big = font('semibold', 100)
    d.text((124, 370), 'Your Raspberry Pi,', font=big, fill=INK)
    d.text((124, 480), 'in your pocket.', font=big, fill=MUTED)
    body = font('regular', 36)
    d.text((130, 650), 'Monitor, control and get alerts from every Pi', font=body, fill=(80, 84, 78))
    d.text((130, 698), 'over plain SSH. Free, open source, no agent.', font=body, fill=(80, 84, 78))
    x = 130
    f = font('medium', 28)
    for t in ['No subscription', 'Open source · MIT', 'Nothing to install']:
        x = chip(d, x, 800, t, f, INK, (249, 249, 247)) + 14
    x = 130
    for t, led in [('Terminal', None), ('Docker', None), ('Processes', None), ('Alerts', GREEN), ('GPIO', None)]:
        x = chip(d, x, 876, t, f, (243, 247, 242), BOARD, led=led) + 12
    pins(img, 130, 1010, n=20, rows=2, size=14, gap=8)
    # phones
    p1 = phone(os.path.join(SHOTS, '01-home.png'), 470)
    p2 = phone(os.path.join(SHOTS, '02-dashboard.png'), 520)
    p3 = phone(os.path.join(SHOTS, '22-dashboard-dark.png'), 470)
    img.alpha_composite(p3, (W - p3.width + 90, 210))
    img.alpha_composite(p1, (W - p1.width - 560, 230))
    img.alpha_composite(p2, (W - p2.width - 230, 90))
    img.convert('RGB').save(os.path.join(ASSETS, 'hero.png'), optimize=True)
    print('hero')


def social_card():
    W, H = 1280, 640
    img = Image.new('RGBA', (W, H), CANVAS + (255,))
    panel = board_panel((W - 80, H - 80), 48)
    img.alpha_composite(panel, (40, 40))
    d = ImageDraw.Draw(img)
    pins(img, 96, 470, n=14, rows=2, size=12, gap=7)
    chip(d, 96, 96, 'OPENPI MANAGER', font('semibold', 22), (243, 247, 242), (255, 255, 255, 20) if False else (27, 75, 57), led=GREEN)
    d.text((92, 190), 'Your Raspberry Pi,', font=font('semibold', 72), fill=(243, 247, 242))
    d.text((92, 272), 'in your pocket.', font=font('semibold', 72), fill=(143, 181, 163))
    d.text((96, 384), 'Free & open-source Pi manager.', font=font('regular', 30), fill=(200, 222, 210))
    d.text((96, 426), 'Terminal · Docker · Processes · Alerts · GPIO', font=font('regular', 30), fill=(200, 222, 210))
    d.text((96, 530), 'github.com/gd03champ/open-pi-manager', font=font('medium', 24), fill=(143, 181, 163))
    p = phone(os.path.join(SHOTS, '02-dashboard.png'), 300)
    img.alpha_composite(p, (W - p.width + 10, 58))
    img.convert('RGB').save(os.path.join(ASSETS, 'social-card.png'), optimize=True)
    print('social card')


def feature_graphic():
    """1024x500 store feature graphic (Google Play + F-Droid)."""
    W, H = 1024, 500
    img = Image.new('RGBA', (W, H), BOARD + (255,))
    dot_grid(img, VIA, gap=26, r=2)
    d = ImageDraw.Draw(img)
    berry = Image.open(BERRY).convert('RGBA')
    berry = berry.resize((int(berry.width * 84 / berry.height), 84), Image.LANCZOS)
    img.alpha_composite(berry, (64, 70))
    d.text((64 + berry.width + 18, 92), 'OpenPi Manager', font=font('semibold', 36), fill=(243, 247, 242))
    d.text((60, 196), 'Your Raspberry Pi,', font=font('semibold', 56), fill=(243, 247, 242))
    d.text((60, 262), 'in your pocket.', font=font('semibold', 56), fill=(143, 181, 163))
    d.text((64, 356), 'Free & open source · no subscription', font=font('regular', 24), fill=(200, 222, 210))
    pins(img, 64, 412, n=14, rows=2, size=10, gap=6)
    p = phone(os.path.join(SHOTS, '02-dashboard.png'), 250)
    img.alpha_composite(p, (W - p.width + 4, 16))
    out = img.convert('RGB')
    out.save(os.path.join(ASSETS, 'feature-graphic.png'), optimize=True)
    fd = os.path.join(ROOT, 'fastlane', 'metadata', 'android', 'en-US', 'images')
    os.makedirs(os.path.join(fd, 'phoneScreenshots'), exist_ok=True)
    out.save(os.path.join(fd, 'featureGraphic.png'), optimize=True)
    # F-Droid shows these in order in the client.
    picks = ['01-home', '02-dashboard', '03-dashboard-bento', '05-processes', '07-docker', '08-container', '19-terminal', '12-alerts', '09-files', '13-cron', '14-gpio', '22-dashboard-dark']
    for i, n in enumerate(picks, 1):
        Image.open(os.path.join(SHOTS, f'{n}.png')).convert('RGB').save(os.path.join(fd, 'phoneScreenshots', f'{i:02d}.png'), optimize=True)
    print('feature graphic + store screenshots')


def features():
    names = ['02-dashboard', '05-processes', '08-container', '19-terminal', '12-alerts', '09-files', '13-cron', '14-gpio']
    labels = ['Live dashboard', 'Process monitor', 'Docker monitor', 'Real terminal', 'Alerts', 'Files & editor', 'Cron jobs', 'GPIO header']
    cols, pw = 4, 420
    tiles = [phone(os.path.join(SHOTS, f'{n}.png'), pw) for n in names]
    tw, th = tiles[0].size
    label_h = 70
    W = cols * tw + 80
    H = 2 * (th + label_h) + 80
    img = Image.new('RGBA', (W, H), CANVAS + (255,))
    dot_grid(img, (222, 224, 218), gap=34, r=2)
    d = ImageDraw.Draw(img)
    f = font('semibold', 40)
    for i, (t, lab) in enumerate(zip(tiles, labels)):
        cx = 40 + (i % cols) * tw
        cy = 40 + (i // cols) * (th + label_h)
        img.alpha_composite(t, (cx, cy))
        lw = d.textlength(lab, font=f)
        d.text((cx + (tw - lw) / 2, cy + th - 70), lab, font=f, fill=INK)
    img.convert('RGB').save(os.path.join(ASSETS, 'features.png'), optimize=True)
    print('features')


def dark_mode():
    a = phone(os.path.join(SHOTS, '02-dashboard.png'), 500)
    b = phone(os.path.join(SHOTS, '22-dashboard-dark.png'), 500)
    W = a.width * 2 - 40
    img = Image.new('RGBA', (W, a.height), CANVAS + (255,))
    half = Image.new('RGBA', (W // 2, a.height), (10, 13, 11, 255))
    img.alpha_composite(half, (W // 2, 0))
    img.alpha_composite(a, (0, 0))
    img.alpha_composite(b, (a.width - 40, 0))
    img.convert('RGB').save(os.path.join(ASSETS, 'dark-mode.png'), optimize=True)
    print('dark mode')


if __name__ == '__main__':
    os.makedirs(ASSETS, exist_ok=True)
    frame_all()
    hero()
    social_card()
    features()
    dark_mode()
    feature_graphic()
