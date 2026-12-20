const educationKey = "personal-website:education:v1";
const educationEditor = document.querySelector("#education-editor");
const educationForm = document.querySelector("#education-form");
const educationStatus = document.querySelector("#education-status");
const educationFields = ["school", "degree", "graduation"];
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
  renderEducation(values);
  try {
    localStorage.setItem(educationKey, JSON.stringify(values));
    educationStatus.textContent = "已保存到当前浏览器。";
  } catch {
    educationStatus.textContent = "当前浏览器无法保存，资料只在本页本次打开时显示。";
  }
});

educationEditor.hidden = false;
