
const fs = require("fs");
const path = require("path");
const os = require("os");
const { execFileSync } = require("child_process");

async function buildAPK(job) {
  const {
    appName,
    packageName,
    version,
    sourceType,
    websiteUrl,
    htmlFile
  } = job;

  if (!/^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/.test(packageName)) {
    throw new Error("Invalid Android package name");
  }

  if (sourceType === "url") {
    const url = new URL(websiteUrl);

    if (url.protocol !== "https:") {
      throw new Error("HTTPS URL required");
    }
  } else if (sourceType !== "html") {
    throw new Error("Unsupported source type");
  }

  const work = fs.mkdtempSync(
    path.join(os.tmpdir(), "mk-apk-")
  );

  try {
    const www = path.join(work, "www");
    fs.mkdirSync(www);

    if (sourceType === "html") {
      if (!htmlFile || !fs.existsSync(htmlFile)) {
        throw new Error("HTML ZIP file not found");
      }

      const entries = execFileSync(
        "unzip",
        ["-Z1", htmlFile],
        { encoding: "utf8" }
      ).split(/\r?\n/).filter(Boolean);

      for (const entry of entries) {
        if (
          entry.startsWith("/") ||
          entry.includes("\\") ||
          entry.split("/").includes("..")
        ) {
          throw new Error("Unsafe ZIP entry detected");
        }
      }

      execFileSync("unzip", ["-q", htmlFile, "-d", www]);

      if (!fs.existsSync(path.join(www, "index.html"))) {
        throw new Error("ZIP must contain index.html");
      }

    } else {
      fs.writeFileSync(
        path.join(www, "index.html"),
        "<!doctype html><html><body>Loading application...</body></html>"
      );
    }

    const capacitorConfig = {
      appId: packageName,
      appName: appName,
      webDir: "www",
      ...(sourceType === "url"
        ? {
            server: {
              url: websiteUrl,
              cleartext: false
            }
          }
        : {})
    };

    fs.writeFileSync(
      path.join(work, "capacitor.config.json"),
      JSON.stringify(capacitorConfig, null, 2)
    );

    const packageData = {
      name: "mk-generated-app",
      version: "1.0.0",
      private: true,
      dependencies: {
        "@capacitor/core": "^7.0.0",
        "@capacitor/android": "^7.0.0",
        "@capacitor/cli": "^7.0.0"
      }
    };

    fs.writeFileSync(
      path.join(work, "package.json"),
      JSON.stringify(packageData, null, 2)
    );

    execFileSync("npm", ["install", "--no-audit", "--no-fund"], {
      cwd: work,
      stdio: "ignore"
    });

    execFileSync("npx", ["cap", "add", "android"], {
      cwd: work,
      stdio: "ignore"
    });

    execFileSync("npx", ["cap", "sync", "android"], {
      cwd: work,
      stdio: "ignore"
    });

    execFileSync(
      "./gradlew",
      ["assembleDebug"],
      {
        cwd: path.join(work, "android"),
        stdio: "ignore"
      }
    );

    const apk = path.join(
      work,
      "android/app/build/outputs/apk/debug/app-debug.apk"
    );

    if (!fs.existsSync(apk)) {
      throw new Error("APK compilation failed: output missing");
    }

    const outputDir = process.env.APK_OUTPUT_DIR || "/app/apks";

    fs.mkdirSync(outputDir, { recursive: true });

    const jobId = job.jobId;

    const output = path.join(outputDir, jobId + ".apk");

    fs.copyFileSync(apk, output);

    return {
      success: true,
      jobId,
      apkPath: output
    };

  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}

module.exports = { buildAPK };
