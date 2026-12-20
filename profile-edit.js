(() => {
  const key = "personal-website:profile-fields:v1";
  let fields;
  try {
    const stored = JSON.parse(localStorage.getItem(key));
    fields = stored && typeof stored === "object" ? stored : {};
  } catch { fields = {}; }

  const element = (tag, label) => {
    const node = document.createElement(tag);
    if (label !== undefined) node.textContent = label;
    return node;
  };

  for (const scope of document.querySelectorAll("[data-profile-scope]")) {
    const targets = scope.hasAttribute("data-profile-auto") ? scope.querySelectorAll("h2, :scope > p, .field-list dd, .scope-grid dd") : scope.querySelectorAll("[data-field]");
    let savedIndex = 0;
    const options = [...targets].map((node) => {
      const label = node.dataset.field || node.previousElementSibling?.textContent || (node.matches("h2") ? "项目名称" : "简述");
      const id = `${scope.dataset.profileScope}:${node.dataset.fieldId || savedIndex++}`;
      const original = node.textContent.trim();
      if (typeof fields[id] === "string") node.textContent = fields[id];
      return { id, label, original, node };
    });
    const disclosure = element("details");
    disclosure.className = "profile-editor profile-fields";
    const summary = element("summary", "编辑此处资料（本机）");
    const form = element("form");
    form.className = "form-stack";
    const choose = element("label", "要编辑的字段");
    const select = element("select");
    const edit = element("label", "字段内容");
    const input = element("textarea");
    input.maxLength = 1600;
    input.rows = 3;
    const actions = element("div");
    actions.className = "profile-links";
    const save = element("button", "保存字段");
    save.className = "button button-secondary";
    const reset = element("button", "恢复发布内容");
    reset.className = "button button-secondary";
    reset.type = "button";
    const status = element("p");
    status.className = "form-status";
    status.setAttribute("role", "status");
    select.append(...options.map(({ label }, index) => new Option(label, String(index))));
    choose.append(select);
    edit.append(input);
    actions.append(save, reset);
    form.append(choose, edit, actions, status);
    disclosure.append(summary, form);
    scope.append(disclosure);

    function current() { return options[Number(select.value)]; }
    function loadField() { input.value = current().node.textContent; status.textContent = ""; }
    function apply(value, restore = false) {
      const { id, node } = current();
      node.textContent = value;
      input.value = value;
      if (restore) delete fields[id];
      else fields[id] = value;
      try {
        localStorage.setItem(key, JSON.stringify(fields));
        status.textContent = restore ? "已恢复发布内容。" : "已保存到当前浏览器。";
      } catch { status.textContent = "本机存储不可用，改动仅在当前页面显示。"; }
    }
    select.addEventListener("change", loadField);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (input.value.trim()) apply(input.value.trim());
      else status.textContent = "请输入内容，或恢复发布内容。";
    });
    reset.addEventListener("click", () => apply(current().original, true));
    loadField();
  }
})();
