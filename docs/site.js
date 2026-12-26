// Copy buttons, plus opening every row when the guide is printed.
document.querySelectorAll('.prompt .btn').forEach(b => {
  const words = b.textContent;
  b.addEventListener('click', async () => {
    const text = b.previousElementSibling;
    try { await navigator.clipboard.writeText(text.textContent); b.textContent = 'Copied'; }
    catch { getSelection().selectAllChildren(text); b.textContent = 'Selected, now copy it'; }
    setTimeout(() => { b.textContent = words; }, 2000);
  });
});
addEventListener('beforeprint', () => document.querySelectorAll('details').forEach(d => { d.open = true; }));
