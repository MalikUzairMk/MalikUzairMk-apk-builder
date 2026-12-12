
const express = require("express");
const multer = require("multer");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const { v4: uuidv4 } = require("uuid");
const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

const uploadDir = path.join(__dirname, "uploads");
const apkDir = process.env.APK_OUTPUT_DIR || path.join(__dirname, "apks");
const workerPath = path.join(__dirname, "worker.js");

fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(apkDir, { recursive: true });

const jobs = new Map();

const allowedOrigins = (process.env.FRONTEND_ORIGIN || "")
  .split(",")
  .map(x => x.trim())
  .filter(Boolean);

app.use(helmet());

app.use(cors({
  origin(origin, callback) {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }
    callback(new Error("Origin not allowed"));
  }
}));

app.use(express.json({ limit: "1mb" }));

app.use("/api/", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10
}));

const storage = multer.diskStorage({
  destination: uploadDir,
  filename(req, file, cb) {
    cb(null, uuidv4() + path.extname(file.originalname).toLowerCase());
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024,
    files: 2
  }
});

function removeUploads(files) {
  for (const group of Object.values(files || {})) {
    for (const file of group) {
      fs.rm(file.path, { force: true }, () => {});
    }
  }
}

function startBuild(job) {
  const child = spawn(
    process.execPath,
    [workerPath],
    {
      cwd: __dirname,
      env: {
        ...process.env,
        APK_OUTPUT_DIR: apkDir
      },
      stdio: ["pipe", "pipe", "pipe"]
    }
  );

  let output = "";
  let errorOutput = "";

  job.status = "building";
  job.progress = null;

  child.stdout.on("data", chunk => {
    output += chunk.toString();
  });

  child.stderr.on("data", chunk => {
    errorOutput += chunk.toString();
  });

  child.on("error", error => {
    job.status = "failed";
    job.error = error.message;
  });

  child.on("close", code => {
    let result;

    try {
      const lines = output.trim().split(/\r?\n/);
      result = JSON.parse(lines[lines.length - 1]);
    } catch {
      result = null;
    }

    if (
      code === 0 &&
      result?.status === "completed" &&
      result.apkPath &&
      fs.existsSync(result.apkPath)
    ) {
      job.status = "completed";
      job.progress = 100;
      job.downloadUrl = "/api/download/" + job.jobId;
      job.error = null;
    } else {
      job.status = "failed";
      job.error =
        result?.error ||
        errorOutput.slice(-2000) ||
        "Android APK compilation failed.";
    }

    if (job.htmlFile) {
      fs.rm(job.htmlFile, { force: true }, () => {});
    }

    if (job.iconFile) {
      fs.rm(job.iconFile, { force: true }, () => {});
    }

    delete job.htmlFile;
    delete job.iconFile;
  });

  child.stdin.end(JSON.stringify(job));
}

app.get("/", (req, res) => {
  res.json({
    name: "MK APK BUILDER",
    status: "Backend online",
    engine: "Android Gradle worker"
  });
});

// CREATE APK BUILD REQUEST

app.post(
  "/api/build",
  upload.fields([
    { name: "htmlFile", maxCount: 1 },
    { name: "appIcon", maxCount: 1 }
  ]),
  (req, res) => {
    const files = req.files || {};

    try {
      const {
        appName,
        packageName,
        version,
        sourceType,
        websiteUrl
      } = req.body;

      const validPackage =
        /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

      if (
        !appName ||
        appName.length > 40 ||
        !packageName ||
        !validPackage.test(packageName) ||
        !version ||
        !/^\d+\.\d+\.\d+$/.test(version)
      ) {
        removeUploads(files);
        return res.status(400).json({
          error: "Invalid application details."
        });
      }

      if (sourceType === "url") {
        let parsed;

        try {
          parsed = new URL(websiteUrl);
        } catch {
          removeUploads(files);
          return res.status(400).json({
            error: "Invalid website URL."
          });
        }

        if (parsed.protocol !== "https:") {
          removeUploads(files);
          return res.status(400).json({
            error: "HTTPS website URL required."
          });
        }

      } else if (sourceType === "html") {
        if (!files.htmlFile?.length) {
          removeUploads(files);
          return res.status(400).json({
            error: "HTML ZIP file is required."
          });
        }

      } else {
        removeUploads(files);
        return res.status(400).json({
          error: "Invalid source type."
        });
      }

      const jobId = uuidv4();

      const job = {
        jobId,
        appName,
        packageName,
        version,
        sourceType,
        websiteUrl: sourceType === "url" ? websiteUrl : null,
        htmlFile: files.htmlFile?.[0]?.path || null,
        iconFile: files.appIcon?.[0]?.path || null,
        status: "queued",
        progress: null,
        error: null,
        downloadUrl: null,
        createdAt: new Date().toISOString()
      };

      jobs.set(jobId, job);

      res.status(202).json({
        jobId,
        status: "queued",
        message: "Build request accepted."
      });

      startBuild(job);

    } catch (error) {
      removeUploads(files);

      res.status(500).json({
        error: "Unable to start build."
      });
    }
  }
);

// CHECK BUILD STATUS

app.get("/api/build/:id", (req, res) => {
  const job = jobs.get(req.params.id);

  if (!job) {
    return res.status(404).json({
      error: "Build job not found."
    });
  }

  res.json({
    jobId: job.jobId,
    status: job.status,
    progress: job.progress,
    error: job.error,
    downloadUrl: job.downloadUrl
  });
});

// DOWNLOAD ACTUAL APK

app.get("/api/download/:id", (req, res) => {
  const job = jobs.get(req.params.id);

  if (!job || job.status !== "completed") {
    return res.status(404).json({
      error: "Completed APK not found."
    });
  }

  const apkPath = path.join(apkDir, job.jobId + ".apk");

  if (!fs.existsSync(apkPath)) {
    return res.status(404).json({
      error: "APK file is unavailable."
    });
  }

  res.download(
    apkPath,
    job.appName.replace(/[^a-zA-Z0-9_-]/g, "_") + ".apk"
  );
});

app.listen(PORT, "0.0.0.0", () => {
  console.log("MK APK BUILDER listening on port " + PORT);
});
