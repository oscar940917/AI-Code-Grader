// 初始化 Lucide 圖標
window.lucide?.createIcons();
// 下拉選單開關
function toggleDropdown() {
    const dropdown = document.getElementById('userDropdown');
    dropdown.classList.toggle('hidden');
}
// 點擊其他地方關閉下拉選單
window.addEventListener('click', function (e) {
    const dropdown = document.getElementById('userDropdown');
    const button = e.target.closest('button');
    if (dropdown && !button && !dropdown.contains(e.target)) {
        dropdown.classList.add('hidden');
    }
});
// 分頁切換邏輯
function switchTab(tabName) { for (const t of ['materials', 'problems', 'grades'])
    document.getElementById('tab-' + t).classList.toggle('hidden', t !== tabName); }
