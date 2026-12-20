const educationKey = "personal-website:education:v1";
const educationEditor = document.querySelector("#education-editor");
const educationForm = document.querySelector("#education-form");
const educationStatus = document.querySelector("#education-status");
const educationFields = ["school", "degree", "major", "start", "graduation", "ranking", "courses"];
const defaults = Object.fromEntries(educationFields.map((field) => [field, document.getElementById(`${field}-value`).textContent.trim()]));

function renderEducation(details) {
  educationFields.forEach((field) => {
    const stored = typeof details?.[field] === "string" ? details[field].trim() : "";
    const input = educationForm.elements[field];
    const display = document.getElementById(`${field}-value`);
    input.value = stored || defaults[field];
    if (input.type === "month" && !input.value) input.value = defaults[field];
    display.textContent = input.value;
    if (display instanceof HTMLTimeElement) display.dateTime = input.value;
  });
}

function monthIndex(value) {
  const [year, month] = value.split("-").map(Number);
  return year * 12 + month;
}

try {
  renderEducation(JSON.parse(localStorage.getItem(educationKey)));
} catch {
  educationStatus.textContent = "无法读取本机教育资料，可以重新填写。";
}

educationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = Object.fromEntries(educationFields.map((field) => [field, educationForm.elements[field].value.trim()]));
  if (monthIndex(values.start || defaults.start) > monthIndex(values.graduation || defaults.graduation)) {
    educationStatus.textContent = "毕业时间不能早于入学时间。";
    return;
  }
  renderEducation(values);
  try {
    localStorage.setItem(educationKey, JSON.stringify(values));
    educationStatus.textContent = "已保存到当前浏览器。";
  } catch {
    educationStatus.textContent = "当前浏览器无法保存，资料只在本页本次打开时显示。";
  }
});

document.querySelector("#education-reset").addEventListener("click", () => {
  renderEducation(null);
  try {
    localStorage.removeItem(educationKey);
    educationStatus.textContent = "已恢复发布的教育资料。";
  } catch {
    educationStatus.textContent = "无法更新本机存储，恢复内容仅在本次打开时显示。";
  }
});

educationEditor.hidden = false;

const resumeInput = document.querySelector("#resume-file");
const resumeLink = document.querySelector("#resume-local-link");
const resumeStatus = document.querySelector("#resume-status");
let resumeUrl = "";
let resumeSelection = 0;
resumeInput.addEventListener("change", async () => {
  const file = resumeInput.files[0];
  if (!file) return;
  const selection = ++resumeSelection;
  resumeInput.value = "";
  if (!/\.pdf$/i.test(file.name) || (file.type && !["application/pdf", "application/octet-stream"].includes(file.type)) || !file.size || file.size > 5 * 1024 * 1024) {
    resumeStatus.textContent = "请选择不超过 5 MB 的 PDF。";
    return;
  }
  try {
    const header = await file.slice(0, 5).text();
    if (selection !== resumeSelection) return;
    if (header !== "%PDF-") throw new Error("所选文件没有有效的 PDF 文件头。");
    if (resumeUrl) URL.revokeObjectURL(resumeUrl);
    resumeUrl = URL.createObjectURL(file);
    resumeLink.href = resumeUrl;
    resumeLink.download = file.name;
    resumeLink.hidden = false;
    resumeStatus.textContent = `已选择 ${file.name}。`;
  } catch (error) {
    if (selection === resumeSelection) resumeStatus.textContent = error.message || "无法读取所选 PDF。";
  }
});
