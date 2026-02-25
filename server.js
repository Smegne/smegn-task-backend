const express = require("express");
const mysql = require("mysql2");
const cors = require("cors");
const dotenv = require("dotenv");

// Load environment variables
dotenv.config();

const app = express();

// Configuration
const PORT = process.env.PORT || 3000;
const NODE_ENV = process.env.NODE_ENV || 'development';

// CORS configuration
const corsOptions = {
  origin: process.env.CORS_ORIGIN ? process.env.CORS_ORIGIN.split(',') : '*',
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'],
  allowedHeaders: process.env.ALLOWED_HEADERS ? process.env.ALLOWED_HEADERS.split(',') : ['Content-Type', 'Authorization'],
  credentials: true,
  optionsSuccessStatus: 200
};

// Middleware
app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// Request logging middleware (only in development)
if (NODE_ENV === 'development') {
  app.use((req, res, next) => {
    console.log(`${new Date().toISOString()} - ${req.method} ${req.url}`);
    next();
  });
}

// Database connection pool (better for production)
const db = mysql.createPool({
  host: process.env.DB_HOST || "localhost",
  user: process.env.DB_USER || "smegn",
  port: process.env.DB_PORT || 3309,
  password: process.env.DB_PASSWORD || "123456@Sm",
  database: process.env.DB_NAME || "smegn_task",
  connectionLimit: parseInt(process.env.DB_CONNECTION_LIMIT) || 10,
  waitForConnections: true,
  queueLimit: 0,
  enableKeepAlive: true,
  keepAliveInitialDelay: 0
});

// Test database connection
db.getConnection((err, connection) => {
  if (err) {
    console.error("❌ Database connection error:", err.message);
    if (NODE_ENV === 'production') {
      // In production, you might want to exit the process
      process.exit(1);
    }
  } else {
    console.log("✅ Connected to MySQL database");
    connection.release();
  }
});

// Promisify db queries for better error handling
const promiseQuery = (sql, params) => {
  return new Promise((resolve, reject) => {
    db.query(sql, params, (err, result) => {
      if (err) reject(err);
      else resolve(result);
    });
  });
};

/* ================= HEALTH CHECK ================= */

app.get("/health", (req, res) => {
  res.json({
    status: "OK",
    timestamp: new Date().toISOString(),
    environment: NODE_ENV,
    database: db ? "connected" : "disconnected"
  });
});

/* ================= MODULE ROUTES ================= */

// Get all modules with task count
app.get("/modules", async (req, res) => {
  try {
    const query = `
      SELECT m.*, COUNT(t.id) as task_count 
      FROM modules m 
      LEFT JOIN tasks t ON m.id = t.module_id 
      GROUP BY m.id 
      ORDER BY m.created_at DESC
    `;
    
    const result = await promiseQuery(query);
    res.json(result);
  } catch (err) {
    console.error("Error fetching modules:", err);
    res.status(500).json({ 
      error: "Failed to fetch modules",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Add module
app.post("/modules", async (req, res) => {
  try {
    const { name } = req.body;

    if (!name || !name.trim()) {
      return res.status(400).json({ message: "Module name is required" });
    }

    const result = await promiseQuery(
      "INSERT INTO modules (name) VALUES (?)", 
      [name.trim()]
    );
    
    res.status(201).json({ 
      message: "Module added successfully",
      id: result.insertId 
    });
  } catch (err) {
    console.error("Error adding module:", err);
    res.status(500).json({ 
      error: "Failed to add module",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Delete module
app.delete("/modules/:id", async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await promiseQuery(
      "DELETE FROM modules WHERE id = ?", 
      [id]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Module not found" });
    }
    
    res.json({ message: "Module deleted successfully" });
  } catch (err) {
    console.error("Error deleting module:", err);
    res.status(500).json({ 
      error: "Failed to delete module",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

/* ================= TASK ROUTES ================= */

// Get tasks by module
app.get("/tasks/:moduleId", async (req, res) => {
  try {
    const { moduleId } = req.params;

    const result = await promiseQuery(
      "SELECT * FROM tasks WHERE module_id = ? ORDER BY created_at DESC",
      [moduleId]
    );
    
    res.json(result);
  } catch (err) {
    console.error("Error fetching tasks:", err);
    res.status(500).json({ 
      error: "Failed to fetch tasks",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Get all tasks (for calendar and stats)
app.get("/tasks/all", async (req, res) => {
  try {
    const query = `
      SELECT t.*, m.name as module_name 
      FROM tasks t 
      LEFT JOIN modules m ON t.module_id = m.id 
      ORDER BY t.created_at DESC
    `;
    
    const result = await promiseQuery(query);
    res.json(result);
  } catch (err) {
    console.error("Error fetching all tasks:", err);
    res.status(500).json({ 
      error: "Failed to fetch tasks",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Add task
app.post("/tasks", async (req, res) => {
  try {
    const { module_id, title, start_time, end_time } = req.body;

    if (!module_id || !title || !start_time || !end_time) {
      return res.status(400).json({ message: "All fields are required" });
    }

    const result = await promiseQuery(
      "INSERT INTO tasks (module_id, title, start_time, end_time) VALUES (?, ?, ?, ?)",
      [module_id, title.trim(), start_time, end_time]
    );
    
    res.status(201).json({ 
      message: "Task added successfully",
      id: result.insertId 
    });
  } catch (err) {
    console.error("Error adding task:", err);
    res.status(500).json({ 
      error: "Failed to add task",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Update task
app.put("/tasks/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const { title, start_time, end_time, completed } = req.body;

    let query = "UPDATE tasks SET ";
    const params = [];

    if (title !== undefined) {
      query += "title = ?, ";
      params.push(title.trim());
    }
    if (start_time !== undefined) {
      query += "start_time = ?, ";
      params.push(start_time);
    }
    if (end_time !== undefined) {
      query += "end_time = ?, ";
      params.push(end_time);
    }
    if (completed !== undefined) {
      query += "completed = ?, ";
      params.push(completed);
    }

    // If no fields to update
    if (params.length === 0) {
      return res.status(400).json({ message: "No fields to update" });
    }

    // Remove trailing comma and space
    query = query.slice(0, -2);
    query += " WHERE id = ?";
    params.push(id);

    const result = await promiseQuery(query, params);
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Task not found" });
    }
    
    res.json({ message: "Task updated successfully" });
  } catch (err) {
    console.error("Error updating task:", err);
    res.status(500).json({ 
      error: "Failed to update task",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Toggle task complete
app.patch("/tasks/:id/toggle", async (req, res) => {
  try {
    const { id } = req.params;

    const result = await promiseQuery(
      "UPDATE tasks SET completed = NOT completed WHERE id = ?",
      [id]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Task not found" });
    }
    
    res.json({ message: "Task toggled successfully" });
  } catch (err) {
    console.error("Error toggling task:", err);
    res.status(500).json({ 
      error: "Failed to toggle task",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Delete task
app.delete("/tasks/:id", async (req, res) => {
  try {
    const { id } = req.params;
    
    const result = await promiseQuery(
      "DELETE FROM tasks WHERE id = ?", 
      [id]
    );
    
    if (result.affectedRows === 0) {
      return res.status(404).json({ message: "Task not found" });
    }
    
    res.json({ message: "Task deleted successfully" });
  } catch (err) {
    console.error("Error deleting task:", err);
    res.status(500).json({ 
      error: "Failed to delete task",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Get statistics
app.get("/stats", async (req, res) => {
  try {
    const queries = {
      totalModules: "SELECT COUNT(*) as count FROM modules",
      totalTasks: "SELECT COUNT(*) as count FROM tasks",
      completedTasks: "SELECT COUNT(*) as count FROM tasks WHERE completed = 1",
      tasksByModule: `
        SELECT m.name, COUNT(t.id) as task_count,
        SUM(CASE WHEN t.completed = 1 THEN 1 ELSE 0 END) as completed_count
        FROM modules m 
        LEFT JOIN tasks t ON m.id = t.module_id 
        GROUP BY m.id
      `
    };

    const [modulesResult, tasksResult, completedResult, byModuleResult] = await Promise.all([
      promiseQuery(queries.totalModules),
      promiseQuery(queries.totalTasks),
      promiseQuery(queries.completedTasks),
      promiseQuery(queries.tasksByModule)
    ]);

    res.json({
      totalModules: modulesResult[0].count,
      totalTasks: tasksResult[0].count,
      completedTasks: completedResult[0].count,
      tasksByModule: byModuleResult
    });
  } catch (err) {
    console.error("Error fetching stats:", err);
    res.status(500).json({ 
      error: "Failed to fetch statistics",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// Get tasks for a specific date
app.get("/tasks/date/:date", async (req, res) => {
  try {
    const { date } = req.params;
    
    const query = `
      SELECT t.*, m.name as module_name 
      FROM tasks t 
      LEFT JOIN modules m ON t.module_id = m.id 
      WHERE DATE(t.created_at) = ?
      ORDER BY t.start_time
    `;
    
    const result = await promiseQuery(query, [date]);
    res.json(result);
  } catch (err) {
    console.error("Error fetching tasks by date:", err);
    res.status(500).json({ 
      error: "Failed to fetch tasks",
      message: NODE_ENV === 'development' ? err.message : undefined
    });
  }
});

// 404 handler for undefined routes
app.use("*", (req, res) => {
  res.status(404).json({ 
    error: "Route not found",
    message: `Cannot ${req.method} ${req.originalUrl}`
  });
});

// Global error handler
app.use((err, req, res, next) => {
  console.error("Unhandled error:", err);
  res.status(500).json({ 
    error: "Internal server error",
    message: NODE_ENV === 'development' ? err.message : undefined
  });
});

// Start server
const server = app.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
  console.log(`🌍 Environment: ${NODE_ENV}`);
  console.log(`📁 API Base URL: http://localhost:${PORT}`);
});

// Graceful shutdown
process.on('SIGTERM', () => {
  console.log('SIGTERM signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
    db.end((err) => {
      if (err) {
        console.error('Error closing database connection:', err);
        process.exit(1);
      }
      console.log('Database connection closed');
      process.exit(0);
    });
  });
});

process.on('SIGINT', () => {
  console.log('SIGINT signal received: closing HTTP server');
  server.close(() => {
    console.log('HTTP server closed');
    db.end((err) => {
      if (err) {
        console.error('Error closing database connection:', err);
        process.exit(1);
      }
      console.log('Database connection closed');
      process.exit(0);
    });
  });
});

module.exports = { app, db }; // For testing purposes