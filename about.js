const educationKey = "personal-website:education:v1";
const educationEditor = document.querySelector("#education-editor");
const educationForm = document.querySelector("#education-form");
const educationStatus = document.querySelector("#education-status");
const educationFields = ["school", "degree", "major", "start", "graduation"];
const defaults = Object.fromEntries(educationFields.map((field) => [field, document.getElementById(`${field}-value`).textContent]));

function renderEducation(details) {
  educationFields.forEach((field) => {
    const value = typeof details?.[field] === "string" ? details[field] : "";
    educationForm.elements[field].value = value;
    document.getElementById(`${field}-value`).textContent = value || defaults[field];
  });
}

try {
  renderEducation(JSON.parse(localStorage.getItem(educationKey)));
} catch {
  educationStatus.textContent = "无法读取本机教育资料，可以重新填写。";
}

educationForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const values = Object.fromEntries(educationFields.map((field) => [field, educationForm.elements[field].value.trim()]));
  if (values.start && values.graduation && educationForm.elements.start.valueAsNumber > educationForm.elements.graduation.valueAsNumber) {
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
