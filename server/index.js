const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const { PrismaClient } = require('@prisma/client');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');

dotenv.config();

const app = express();
const prisma = new PrismaClient();
const PORT = process.env.PORT || 3001;

app.set('trust proxy', 1);

if (!process.env.JWT_SECRET) {
  console.warn('Warning: JWT_SECRET is not set. Auth login and verification will fail until it is configured.');
}

const allowedOrigins = process.env.CORS_ORIGIN
  ? process.env.CORS_ORIGIN.split(',').map(origin => origin.trim()).filter(Boolean)
  : null;

app.use(cors(allowedOrigins ? { origin: allowedOrigins } : undefined));
app.use(express.json());

// Serve uploads folder statically (check temp uploads on Vercel, then bundled uploads)
const path = require('path');
const fs = require('fs');
const isVercel = Boolean(process.env.VERCEL);
const bundledUploadsDir = path.join(__dirname, 'uploads');
const uploadsDir = isVercel ? path.join('/tmp', 'uploads') : bundledUploadsDir;
try {
  fs.mkdirSync(uploadsDir, { recursive: true });
} catch (err) {
  console.warn('Could not create uploads directory:', err.message);
}
app.use('/uploads', express.static(uploadsDir));
if (isVercel) {
  app.use('/uploads', express.static(bundledUploadsDir));
}

// Configure Multer for file uploads (Vercel Blob when configured, local disk otherwise)
const multer = require('multer');
const useBlob = Boolean(process.env.BLOB_READ_WRITE_TOKEN);
const storage = useBlob
  ? multer.memoryStorage()
  : multer.diskStorage({
      destination: (req, file, cb) => cb(null, uploadsDir),
      filename: (req, file, cb) => cb(null, Date.now() + '-' + file.originalname.replace(/\s+/g, '-'))
    });
const upload = multer({ storage });

const getBaseUrl = (req) => {
  if (process.env.PUBLIC_URL) {
    return process.env.PUBLIC_URL.replace(/\/+$/, '');
  }
  return `${req.protocol}://${req.get('host')}`;
};

// --- Authentication Middleware ---
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (token == null) return res.sendStatus(401);

  jwt.verify(token, process.env.JWT_SECRET, (err, user) => {
    if (err) return res.sendStatus(403);
    req.user = user;
    next();
  });
};

// --- Auth Routes ---
app.post('/api/auth/setup', async (req, res) => {
  try {
    const adminCount = await prisma.admin.count();
    if (adminCount > 0) {
      return res.status(400).json({ error: 'Admin already exists' });
    }
    
    const { email, password } = req.body;
    if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
    
    const hashedPassword = await bcrypt.hash(password, 10);
    const admin = await prisma.admin.create({
      data: { email, password: hashedPassword }
    });
    
    res.json({ message: 'Admin created successfully', adminId: admin.id });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const admin = await prisma.admin.findUnique({ where: { email } });
    
    if (!admin) return res.status(400).json({ error: 'Invalid credentials' });
    
    const validPassword = await bcrypt.compare(password, admin.password);
    if (!validPassword) return res.status(400).json({ error: 'Invalid credentials' });
    
    const token = jwt.sign({ id: admin.id, email: admin.email }, process.env.JWT_SECRET, { expiresIn: '24h' });
    res.json({ token });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/api/auth/verify', authenticateToken, (req, res) => {
  res.json({ valid: true, user: req.user });
});

// --- Project Routes ---
const PROJECT_FIELDS = [
  'title', 'slug', 'shortDesc', 'fullDesc', 'client', 'industry',
  'category', 'role', 'year', 'duration', 'platform', 'projectUrl',
  'thumbnail', 'heroImage', 'gallery', 'tools', 'services', 'results',
  'status', 'isFeatured', 'order', 'seoTitle', 'seoDesc', 'ogImage'
];

const pickProjectData = (body = {}) => {
  const data = {};
  for (const field of PROJECT_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(body, field) && body[field] !== undefined) {
      data[field] = body[field];
    }
  }
  if (typeof data.title === 'string') data.title = data.title.trim();
  if (typeof data.slug === 'string') data.slug = data.slug.trim();
  if (typeof data.projectUrl === 'string') data.projectUrl = data.projectUrl.trim();
  if (data.isFeatured !== undefined) data.isFeatured = Boolean(data.isFeatured);
  return data;
};

const handlePrismaError = (res, error) => {
  if (error?.code === 'P2002') {
    return res.status(409).json({ error: 'A project with this slug already exists. Please use a unique slug.' });
  }
  if (error?.code === 'P2025') {
    return res.status(404).json({ error: 'Project not found.' });
  }
  return res.status(500).json({ error: error.message });
};

app.get('/api/projects', async (req, res) => {
  try {
    const projects = await prisma.project.findMany({
      orderBy: { order: 'asc' }
    });
    res.json(projects);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/projects', async (req, res) => {
  try {
    const data = pickProjectData(req.body);
    if (!data.title || !data.slug) {
      return res.status(400).json({ error: 'Project title and slug are required.' });
    }
    const project = await prisma.project.create({ data });
    res.json(project);
  } catch (error) {
    handlePrismaError(res, error);
  }
});

app.put('/api/projects/:id', async (req, res) => {
  try {
    const data = pickProjectData(req.body);
    const project = await prisma.project.update({
      where: { id: req.params.id },
      data
    });
    res.json(project);
  } catch (error) {
    handlePrismaError(res, error);
  }
});

app.delete('/api/projects/:id', async (req, res) => {
  try {
    await prisma.project.delete({
      where: { id: req.params.id }
    });
    res.json({ message: 'Project deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- Experience Routes ---
app.get('/api/experiences', async (req, res) => {
  try {
    const experiences = await prisma.experience.findMany({
      orderBy: { order: 'asc' }
    });
    res.json(experiences);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/experiences', async (req, res) => {
  try {
    const experience = await prisma.experience.create({
      data: req.body
    });
    res.json(experience);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/experiences/:id', async (req, res) => {
  try {
    const experience = await prisma.experience.update({
      where: { id: req.params.id },
      data: req.body
    });
    res.json(experience);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/experiences/:id', async (req, res) => {
  try {
    await prisma.experience.delete({
      where: { id: req.params.id }
    });
    res.json({ message: 'Experience deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- Case Studies Routes ---
app.get('/api/case-studies', async (req, res) => {
  try {
    const caseStudies = await prisma.caseStudy.findMany({
      orderBy: { createdAt: 'desc' }
    });
    res.json(caseStudies);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/case-studies', async (req, res) => {
  try {
    const caseStudy = await prisma.caseStudy.create({
      data: req.body
    });
    res.json(caseStudy);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/case-studies/:id', async (req, res) => {
  try {
    await prisma.caseStudy.delete({
      where: { id: req.params.id }
    });
    res.json({ message: 'Case Study deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- Case Study Block Routes ---
app.get('/api/case-studies/:caseStudyId/blocks', async (req, res) => {
  try {
    const blocks = await prisma.caseStudyBlock.findMany({
      where: { caseStudyId: req.params.caseStudyId },
      orderBy: { order: 'asc' }
    });
    res.json(blocks);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/case-studies/:caseStudyId/blocks', async (req, res) => {
  try {
    // Get highest order
    const lastBlock = await prisma.caseStudyBlock.findFirst({
      where: { caseStudyId: req.params.caseStudyId },
      orderBy: { order: 'desc' }
    });
    const order = lastBlock ? lastBlock.order + 1 : 0;

    const block = await prisma.caseStudyBlock.create({
      data: {
        ...req.body,
        caseStudyId: req.params.caseStudyId,
        order
      }
    });
    res.json(block);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/blocks/reorder', async (req, res) => {
  try {
    const { blocks } = req.body; // Array of { id, order }
    const updates = blocks.map(b => 
      prisma.caseStudyBlock.update({
        where: { id: b.id },
        data: { order: b.order }
      })
    );
    await prisma.$transaction(updates);
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.put('/api/blocks/:id', async (req, res) => {
  try {
    const block = await prisma.caseStudyBlock.update({
      where: { id: req.params.id },
      data: req.body
    });
    res.json(block);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/blocks/:id', async (req, res) => {
  try {
    await prisma.caseStudyBlock.delete({
      where: { id: req.params.id }
    });
    res.json({ message: 'Block deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Navigation API
app.get('/api/navigation', async (req, res) => {
  try {
    const navItems = await prisma.navigationItem.findMany({ orderBy: { order: 'asc' } });
    res.json(navItems);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/navigation', async (req, res) => {
  try {
    const item = await prisma.navigationItem.create({ data: req.body });
    res.json(item);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.delete('/api/navigation/:id', async (req, res) => {
  try {
    await prisma.navigationItem.delete({ where: { id: req.params.id } });
    res.json({ message: 'Navigation item deleted' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Global Settings API
app.get('/api/settings/:key', async (req, res) => {
  try {
    const setting = await prisma.globalSetting.findUnique({
      where: { key: req.params.key }
    });
    if (setting) {
      res.json(JSON.parse(setting.value));
    } else {
      res.json(null);
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.post('/api/settings', async (req, res) => {
  try {
    const { key, value } = req.body;
    const setting = await prisma.globalSetting.upsert({
      where: { key },
      update: { value: JSON.stringify(value) },
      create: { key, value: JSON.stringify(value) }
    });
    res.json(setting);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// --- Media Library Routes ---
app.get('/api/media', async (req, res) => {
  try {
    const baseUrl = getBaseUrl(req);
    if (useBlob) {
      const { list } = await import('@vercel/blob');
      const { blobs } = await list({ token: process.env.BLOB_READ_WRITE_TOKEN });
      const blobUrls = blobs.map(blob => blob.url);
      let bundledUrls = [];
      try {
        bundledUrls = fs.readdirSync(bundledUploadsDir).map(file => `${baseUrl}/uploads/${file}`);
      } catch {
        bundledUrls = [];
      }
      return res.json([...blobUrls, ...bundledUrls]);
    }
    const files = fs.readdirSync(uploadsDir);
    const mediaUrls = files.map(file => `${baseUrl}/uploads/${file}`);
    res.json(mediaUrls);
  } catch (error) {
    res.status(500).json({ error: error.message || 'Failed to read media directory' });
  }
});

app.post('/api/media', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (useBlob) {
      const { put } = await import('@vercel/blob');
      const safeName = `${Date.now()}-${req.file.originalname.replace(/\s+/g, '-')}`;
      const blob = await put(safeName, req.file.buffer, {
        access: 'public',
        contentType: req.file.mimetype,
        token: process.env.BLOB_READ_WRITE_TOKEN,
      });
      return res.json({ url: blob.url });
    }
    const fileUrl = `${getBaseUrl(req)}/uploads/${req.file.filename}`;
    res.json({ url: fileUrl });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Start Server (when run directly)
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`CRM Backend running on port ${PORT}`);
  });
}

module.exports = app;
