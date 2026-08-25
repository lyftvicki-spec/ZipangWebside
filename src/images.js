const path = require('node:path');
const fs = require('node:fs');
const sharp = require('sharp');

const uploadsRoot = path.join(__dirname, '..', 'uploads');
const myImagesRoot = path.join(__dirname, '..', 'My images');

const imageDir = path.join(myImagesRoot, 'products');
const fileDir = path.join(uploadsRoot, 'files');
const slidesDir = path.join(myImagesRoot, 'slides');
const catImgDir = path.join(myImagesRoot, 'categories');
const brandImgDir = path.join(myImagesRoot, 'brands');

const WEBP_QUALITY = 80;
const MAX_WIDTH = 1600;

function destFor(fieldname) {
  return fieldname === 'image' || fieldname === 'crop' ? imageDir
    : fieldname === 'slides' ? slidesDir
    : fieldname === 'cat_image' ? catImgDir
    : fieldname === 'brand_logo' ? brandImgDir
    : fileDir;
}

const webpStorage = {
  _handleFile(req, file, cb) {
    const isImg = /^image\//i.test(file.mimetype || '');
    const dest = destFor(file.fieldname);
    const base = Date.now() + '_' + Math.round(Math.random() * 1e6);
    const ext = path.extname(file.originalname).toLowerCase();
    const filename = isImg ? base + '.webp' : base + (ext || '');
    const absPath = path.join(dest, filename);
    const out = fs.createWriteStream(absPath);
    out.on('error', (err) => {
      try { fs.unlinkSync(absPath); } catch (e) {}
      cb(err);
    });
    out.on('finish', () => {
      try {
        cb(null, { filename, path: absPath, size: fs.statSync(absPath).size });
      } catch (e) { cb(e); }
    });
    if (isImg) {
      const transform = sharp({ failOn: 'none' })
        .rotate()
        .resize({ width: MAX_WIDTH, withoutEnlargement: true })
        .webp({ quality: WEBP_QUALITY });
      transform.on('error', (err) => {
        try { fs.unlinkSync(absPath); } catch (e) {}
        cb(err);
      });
      file.stream.pipe(transform).pipe(out);
    } else {
      file.stream.pipe(out);
    }
  },
  _removeFile(req, file, cb) {
    try { fs.unlinkSync(file.path); } catch (e) {}
    cb(null);
  },
};

module.exports = { webpStorage, imageDir, fileDir, slidesDir, catImgDir, brandImgDir, WEBP_QUALITY, MAX_WIDTH };
