const navigation = document.querySelector("#site-nav, #page-nav");
const navigationLinks = [...navigation.querySelectorAll("a")];
const menuToggle = document.querySelector(".menu-toggle");
const smallScreen = window.matchMedia("(max-width: 52rem)");

function setMenuOpen(isOpen) {
  menuToggle.setAttribute("aria-expanded", String(isOpen));
  navigation.hidden = smallScreen.matches && !isOpen;
}

function updateMenuLayout() {
  menuToggle.hidden = !smallScreen.matches;
  navigation.classList.toggle("is-disclosure", smallScreen.matches);
  if (smallScreen.matches && navigation.contains(document.activeElement)) {
    menuToggle.focus();
  }
  setMenuOpen(false);
}

function markLinkedSection() {
  if (navigation.id !== "site-nav") return;
  const matchingLink = navigationLinks.find((link) => link.hash === window.location.hash);
  const currentLink = matchingLink || navigationLinks[0];
  navigationLinks.forEach((link) => link.removeAttribute("aria-current"));
  currentLink.setAttribute("aria-current", "location");
}

menuToggle.addEventListener("click", () => setMenuOpen(navigation.hidden));
smallScreen.addEventListener("change", updateMenuLayout);
window.addEventListener("hashchange", markLinkedSection);

navigation.addEventListener("click", (event) => {
  const link = event.target.closest("a");
  if (!smallScreen.matches || !link) return;

  if (link.pathname === location.pathname && link.search === location.search && link.hash) {
    document.getElementById(link.hash.slice(1))?.focus({ preventScroll: true });
  }
  setMenuOpen(false);
});

document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && menuToggle.getAttribute("aria-expanded") === "true") {
    setMenuOpen(false);
    menuToggle.focus();
  }
});

document.addEventListener("click", (event) => {
  if (!navigation.contains(event.target) && !menuToggle.contains(event.target)) {
    setMenuOpen(false);
  }
});

updateMenuLayout();
markLinkedSection();

const filters = document.querySelector(".filters");
if (filters) {
  const filterButtons = [...filters.querySelectorAll("button")];
  const projectCards = [...document.querySelectorAll(".project-card")];
  const filterStatus = document.querySelector("#filter-status");

  filters.addEventListener("click", (event) => {
    const selected = event.target.closest("button[data-filter]");
    if (!selected) return;

    filterButtons.forEach((button) => {
      button.setAttribute("aria-pressed", String(button === selected));
    });

    const category = selected.dataset.filter;
    let visibleCount = 0;
    projectCards.forEach((card) => {
      const matches = category === "all" || card.dataset.category === category;
      card.hidden = !matches;
      if (matches) visibleCount += 1;
    });
    filterStatus.textContent = `已显示 ${visibleCount} 个项目。`;
  });

  filters.hidden = false;
}
