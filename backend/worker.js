
const { buildAPK } = require("./build-apk");

async function main() {
  try {
    let input = "";

    for await (const chunk of process.stdin) {
      input += chunk;
    }

    const job = JSON.parse(input);

    if (!job.jobId) {
      throw new Error("Job ID is required");
    }

    console.log("Starting real Android APK build...");

    const result = await buildAPK(job);

    process.stdout.write(
      JSON.stringify({
        status: "completed",
        jobId: result.jobId,
        apkPath: result.apkPath
      }) + "\n"
    );

  } catch (error) {
    process.stderr.write(error.message + "\n");

    process.stdout.write(
      JSON.stringify({
        status: "failed",
        error: error.message
      }) + "\n"
    );

    process.exitCode = 1;
  }
}

main();
