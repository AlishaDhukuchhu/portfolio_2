const path = require('path');
const sqlite3 = require('sqlite3').verbose();
const { PrismaClient } = require('@prisma/client');

const sqlitePath = path.join(__dirname, 'prisma', 'dev.db');

if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.startsWith('postgres')) {
  console.error('Error: Please set DATABASE_URL to your PostgreSQL (Neon) connection string first.');
  console.error('Example (PowerShell):');
  console.error("  $env:DATABASE_URL='postgresql://...'");
  console.error('  node sync-sqlite-to-postgres.js');
  process.exit(1);
}

const prisma = new PrismaClient();

function readAll(db, table) {
  return new Promise((resolve, reject) => {
    db.all(`SELECT * FROM "${table}"`, (err, rows) => {
      if (err) {
        if (err.message.includes('no such table')) return resolve([]);
        return reject(err);
      }
      resolve(rows || []);
    });
  });
}

function toBool(val) {
  if (val === null || val === undefined) return false;
  return Boolean(val);
}

function toDate(val) {
  if (!val) return new Date();
  if (val instanceof Date) return val;
  if (typeof val === 'number') return new Date(val);
  const parsed = new Date(val);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}

function rewriteLocalhostUrls(row) {
  const out = {};
  for (const [k, v] of Object.entries(row)) {
    if (typeof v === 'string') {
      out[k] = v.replace(/http:\/\/localhost:3001\/uploads\//g, '/uploads/');
    } else {
      out[k] = v;
    }
  }
  return out;
}

async function main() {
  const db = new sqlite3.Database(sqlitePath, sqlite3.OPEN_READONLY);

  try {
    console.log(`Reading local SQLite data from ${sqlitePath}...`);

    const admins = (await readAll(db, 'Admin')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return { ...row, createdAt: toDate(row.createdAt) };
    });

    const projects = (await readAll(db, 'Project')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return {
        ...row,
        isFeatured: toBool(row.isFeatured),
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
      };
    });

    const caseStudies = (await readAll(db, 'CaseStudy')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return {
        ...row,
        createdAt: toDate(row.createdAt),
        updatedAt: toDate(row.updatedAt),
      };
    });

    const caseStudyBlocks = (await readAll(db, 'CaseStudyBlock')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return { ...row, isHidden: toBool(row.isHidden) };
    });

    const experiences = (await readAll(db, 'Experience')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return {
        ...row,
        isCurrent: toBool(row.isCurrent),
        isPublished: toBool(row.isPublished),
        spansMultiple: toBool(row.spansMultiple),
      };
    });

    const skills = (await readAll(db, 'Skill')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return { ...row, isVisible: toBool(row.isVisible) };
    });

    const services = (await readAll(db, 'Service')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return { ...row, isVisible: toBool(row.isVisible) };
    });

    const testimonials = (await readAll(db, 'Testimonial')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return {
        ...row,
        isFeatured: toBool(row.isFeatured),
        isPublished: toBool(row.isPublished),
      };
    });

    const contactMessages = (await readAll(db, 'ContactMessage')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return { ...row, createdAt: toDate(row.createdAt) };
    });

    const navigationItems = (await readAll(db, 'NavigationItem')).map(r => {
      const row = rewriteLocalhostUrls(r);
      return { ...row, isVisible: toBool(row.isVisible) };
    });

    const globalSettings = (await readAll(db, 'GlobalSetting')).map(rewriteLocalhostUrls);

    for (const row of admins) {
      await prisma.admin.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced Admin: ${admins.length}`);

    for (const row of projects) {
      await prisma.project.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced Project: ${projects.length}`);

    for (const row of caseStudies) {
      await prisma.caseStudy.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced CaseStudy: ${caseStudies.length}`);

    for (const row of caseStudyBlocks) {
      await prisma.caseStudyBlock.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced CaseStudyBlock: ${caseStudyBlocks.length}`);

    for (const row of experiences) {
      await prisma.experience.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced Experience: ${experiences.length}`);

    for (const row of skills) {
      await prisma.skill.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced Skill: ${skills.length}`);

    for (const row of services) {
      await prisma.service.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced Service: ${services.length}`);

    for (const row of testimonials) {
      await prisma.testimonial.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced Testimonial: ${testimonials.length}`);

    for (const row of contactMessages) {
      await prisma.contactMessage.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced ContactMessage: ${contactMessages.length}`);

    for (const row of navigationItems) {
      await prisma.navigationItem.upsert({ where: { id: row.id }, update: row, create: row });
    }
    console.log(`Synced NavigationItem: ${navigationItems.length}`);

    for (const row of globalSettings) {
      await prisma.globalSetting.upsert({ where: { key: row.key }, update: row, create: row });
    }
    console.log(`Synced GlobalSetting: ${globalSettings.length}`);

    console.log('Done! Local SQLite data has been synced to PostgreSQL.');
  } finally {
    db.close();
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error('Sync failed:', err);
  process.exit(1);
});
