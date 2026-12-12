const sourceType = document.getElementById("sourceType");
const urlBox = document.getElementById("urlBox");
const fileBox = document.getElementById("fileBox");

const form = document.getElementById("buildForm");
const statusBox = document.getElementById("status");
const buildBtn = document.getElementById("buildBtn");

const websiteUrl = document.getElementById("websiteUrl");
const htmlFile = document.getElementById("htmlFile");
const appIcon = document.getElementById("appIcon");

let buildCount = 0;

// SOURCE SELECTION

function updateSource() {
 const isUrl = sourceType.value === "url";
 
 urlBox.hidden = !isUrl;
 fileBox.hidden = isUrl;
 
 websiteUrl.required = isUrl;
 htmlFile.required = !isUrl;
}

sourceType.addEventListener("change", updateSource);

updateSource();

// ICON PREVIEW

appIcon.addEventListener("change", function() {
 const file = this.files[0];
 
 if (!file) return;
 
 if (file.type !== "image/png") {
  alert("Please select a PNG image.");
  this.value = "";
  return;
 }
 
 const reader = new FileReader();
 
 reader.onload = function(e) {
  document.getElementById("previewImage").src =
   e.target.result;
  
  document.getElementById("iconPreview").hidden = false;
 };
 
 reader.readAsDataURL(file);
});

// APK BUILD REQUEST

form.addEventListener("submit", async function(e) {
 e.preventDefault();
 
 const data = new FormData();
 
 data.append(
  "appName",
  document.getElementById("appName").value.trim()
 );
 
 data.append(
  "packageName",
  document.getElementById("packageName").value.trim()
 );
 
 data.append(
  "version",
  document.getElementById("version").value.trim()
 );
 
 data.append("sourceType", sourceType.value);
 
 if (sourceType.value === "url") {
  data.append("websiteUrl", websiteUrl.value);
 } else {
  if (!htmlFile.files.length) {
   alert("Please upload an HTML ZIP file.");
   return;
  }
  
  data.append("htmlFile", htmlFile.files[0]);
 }
 
 if (appIcon.files.length) {
  data.append("appIcon", appIcon.files[0]);
 }
 
 buildBtn.disabled = true;
 buildBtn.textContent = "SUBMITTING...";
 
 statusBox.textContent =
  "Connecting to the APK build server...";
 
 try {
  const response = await fetch("/api/build", {
   method: "POST",
   body: data
  });
  
  const result = await response.json();
  
  if (!response.ok) {
   throw new Error(
    result.error || "Build request failed."
   );
  }
  
  statusBox.textContent =
   "Build job created. Job ID: " + result.jobId;
  
  checkBuild(result.jobId);
  
 } catch (error) {
  statusBox.textContent =
   "Backend not connected or error: " + error.message;
  
  buildBtn.disabled = false;
  buildBtn.textContent = "⚡ BUILD ANDROID APK";
 }
});

// CHECK REAL BUILD STATUS

async function checkBuild(jobId) {
 try {
  const response = await fetch(
   "/api/build/" + encodeURIComponent(jobId)
  );
  
  const result = await response.json();
  
  if (!response.ok) {
   throw new Error(
    result.error || "Status unavailable."
   );
  }
  
  statusBox.textContent =
   "Build Status: " + result.status +
   " | Progress: " + (result.progress ?? 0) + "%";
  
  if (result.status === "completed") {
   
   if (!result.downloadUrl) {
    throw new Error("APK download URL missing.");
   }
   
   const link = document.createElement("a");
   
   link.href = result.downloadUrl;
   link.textContent = "📥 DOWNLOAD REAL APK";
   link.style.display = "block";
   link.style.marginTop = "15px";
   link.style.color = "#d8a5ff";
   
   statusBox.appendChild(link);
   
   buildCount++;
   document.getElementById("totalBuilds").textContent =
    buildCount;
   
   addHistory(jobId);
   
   buildBtn.disabled = false;
   buildBtn.textContent = "⚡ BUILD ANDROID APK";
   return;
  }
  
  if (result.status === "failed") {
   statusBox.textContent +=
    " | " + (result.error || "Build failed.");
   
   buildBtn.disabled = false;
   buildBtn.textContent = "⚡ BUILD ANDROID APK";
   return;
  }
  
  setTimeout(function() {
   checkBuild(jobId);
  }, 3000);
  
 } catch (error) {
  statusBox.textContent =
   "Status error: " + error.message;
  
  buildBtn.disabled = false;
  buildBtn.textContent = "⚡ BUILD ANDROID APK";
 }
}

// BUILD HISTORY

function addHistory(jobId) {
 const item = document.createElement("div");
 
 item.className = "status";
 item.textContent = "Completed APK | " + jobId;
 
 document.getElementById("appHistory").prepend(item);
}