window.lucide?.createIcons();
function switchTab(t) { document.getElementById("tab-practice").classList.toggle("hidden", t === "exam"); document.getElementById("tab-exam").classList.toggle("hidden", t !== "exam"); }
