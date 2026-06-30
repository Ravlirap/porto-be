const { Pool } = require("pg");
require("dotenv").config();

const pool = new Pool({
  user: process.env.DB_USER || "postgres",
  host: process.env.DB_HOST || "localhost",
  database: process.env.DB_NAME || "portfolio_db",
  password: process.env.DB_PASSWORD || "ravli123",
  port: process.env.DB_PORT || 5432,
});

// ─── Data Pool ───────────────────────────────────────────────────────────────

const titles = [
  "DevDeploy Console", "Payflow SDK", "Linear Task Sync", "AuthShield API",
  "CloudMetrics Dashboard", "ShopCart Engine", "NotifyHub Service", "FileVault System",
  "ChatStream App", "DataPipeline Builder", "SearchIndex Pro", "MediaCDN Manager",
  "WorkFlow Automator", "ReportGen Studio", "EventQueue Broker", "CacheLayer Redis",
  "MapRoute Tracker", "AnalyticsCore Engine", "FormBuilder Dynamic", "LogViewer Pro",
];

const tags = [
  "Cloud Hosting Platform", "Payment Integration", "Productivity Application",
  "Authentication Service", "Analytics Dashboard", "E-Commerce System",
  "Notification Service", "File Management", "Real-time Chat", "Data Pipeline",
  "Search Engine", "Media Management", "Workflow Automation", "Report Generator",
  "Event Broker", "Caching Layer", "Location Tracker", "Analytics Engine",
  "Form Builder", "Log Management",
];

const descriptions = [
  "A minimalist cloud deployment dashboard built for serverless functions, static site hosting, and real-time build log streaming.",
  "A unified payment orchestration layer supporting tokenized checkouts, split merchant transactions, and automated invoices.",
  "A high-speed task management board optimized for keyboard-first hotkeys, offline syncing, and shared workspaces.",
  "A robust authentication service with JWT rotation, OAuth2 provider integration, and session management.",
  "A real-time metrics dashboard aggregating server telemetry, API latency, and error rate visualization.",
  "A performant e-commerce engine with cart management, inventory sync, and checkout flow optimization.",
  "A scalable notification hub supporting email, SMS, push, and webhook delivery channels.",
  "A secure file vault system with encrypted storage, versioning, and granular access permissions.",
  "A WebSocket-powered chat application with rooms, presence indicators, and message history.",
  "A visual data pipeline builder with drag-and-drop stages, transformation logic, and scheduling.",
];

const techStacks = [
  ["React.js", "Vite", "Node.js", "WebSocket"],
  ["Laravel", "PHP", "MySQL", "REST API"],
  ["React.js", "Express.js", "MongoDB", "JWT"],
  ["Node.js", "PostgreSQL", "Redis", "Docker"],
  ["Vue.js", "FastAPI", "ClickHouse", "Grafana"],
  ["Next.js", "Prisma", "PostgreSQL", "Stripe"],
  ["Node.js", "RabbitMQ", "MySQL", "Firebase"],
  ["Go", "S3", "PostgreSQL", "gRPC"],
  ["React.js", "Socket.io", "Redis", "Node.js"],
  ["Python", "Airflow", "Spark", "PostgreSQL"],
];

const statuses = ["active", "archived", "in_progress"];

// ─── Helpers ─────────────────────────────────────────────────────────────────

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randomInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;
const randomDate = () => {
  const start = new Date(2022, 0, 1);
  const end = new Date(2025, 11, 31);
  return new Date(start.getTime() + Math.random() * (end.getTime() - start.getTime()));
};

function generateProject(index) {
  const titleBase = titles[index % titles.length];
  const suffix = Math.floor(index / titles.length);
  const title = suffix === 0 ? titleBase : `${titleBase} v${suffix + 1}`;

  return {
    title,
    tag: pick(tags),
    description: pick(descriptions),
    tech_stack: pick(techStacks),
    github_url: `https://github.com/ravdev/${title.toLowerCase().replace(/\s+/g, "-")}`,
    status: pick(statuses),
    stars: randomInt(0, 2400),
    created_at: randomDate(),
  };
}

// ─── Main Seeder ─────────────────────────────────────────────────────────────

async function seed() {
  const client = await pool.connect();

  try {
    console.log("🗄️  Creating table if not exists...");

    await client.query(`
      CREATE TABLE IF NOT EXISTS projects (
        id          SERIAL PRIMARY KEY,
        title       VARCHAR(255)  NOT NULL,
        tag         VARCHAR(100),
        description TEXT,
        tech_stack  TEXT[],
        github_url  VARCHAR(500),
        status      VARCHAR(50)   DEFAULT 'active',
        stars       INTEGER       DEFAULT 0,
        created_at  TIMESTAMP     DEFAULT NOW()
      );
    `);

    // Buat index untuk performa pagination
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_projects_created_at ON projects(created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_projects_status     ON projects(status);
    `);

    console.log("🧹 Clearing existing data...");
    await client.query("TRUNCATE TABLE projects RESTART IDENTITY;");

    console.log("🌱 Seeding 5000 projects...");

    const TOTAL   = 5000;
    const BATCH   = 500; // insert per batch untuk performa
    let inserted  = 0;

    for (let batch = 0; batch < TOTAL / BATCH; batch++) {
      const values = [];
      const params = [];
      let   paramIdx = 1;

      for (let i = 0; i < BATCH; i++) {
        const index   = batch * BATCH + i;
        const project = generateProject(index);

        values.push(`(
          $${paramIdx++}, $${paramIdx++}, $${paramIdx++},
          $${paramIdx++}, $${paramIdx++}, $${paramIdx++},
          $${paramIdx++}, $${paramIdx++}
        )`);

        params.push(
          project.title,
          project.tag,
          project.description,
          project.tech_stack,
          project.github_url,
          project.status,
          project.stars,
          project.created_at,
        );
      }

      await client.query(
        `INSERT INTO projects (title, tag, description, tech_stack, github_url, status, stars, created_at)
         VALUES ${values.join(", ")}`,
        params,
      );

      inserted += BATCH;
      console.log(`   ✅ ${inserted}/${TOTAL} inserted`);
    }

    console.log("\n Seeding complete! 5000 projects ready.");
  } catch (err) {
    console.error("❌ Seed failed:", err.message);
  } finally {
    client.release();
    await pool.end();
  }
}

seed();