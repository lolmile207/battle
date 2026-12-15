const boardEl = document.querySelector('#board'),
    sizeEl = document.querySelector('#size'),
    output = document.querySelector('#output');

let size = 11,
    tool = 'S',
    grid = [];
for (let n = 5; n <= 31; n += 2) {
    const o = document.createElement('option');
    o.value = n;
    o.textContent = `${n} × ${n}`;
    if (n === 11) o.selected = true;
    sizeEl.append(o)
}

function blank(n) {
    return Array.from({
        length: n
    }, () => Array(n).fill('.'))
}

let isPainting = false;
window.addEventListener('pointerup', () => { isPainting = false; });

function render() {
    const cellPx = Math.max(18, Math.min(40, Math.floor(640 / size)));
    boardEl.style.gridTemplateColumns = `repeat(${size}, ${cellPx}px)`;
    boardEl.innerHTML = '';
    document.querySelector('#dimensions').textContent = `${size} × ${size} · ${grid.flat().filter(v => v === 'S').length} spawn(s)`;
    const mid = Math.floor(size / 2);
    grid.forEach((row, y) => row.forEach((v, x) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'border-r border-b border-black flex items-center justify-center text-xs cursor-pointer relative overflow-hidden';
        b.style.width = `${cellPx}px`;
        b.style.height = `${cellPx}px`;
        if (Math.abs(x - mid) <= 1 && Math.abs(y - mid) <= 1) b.classList.add('bg-amber-50');
        b.title = `${x}, ${y} — ${v}`;

        if (v === '#') {
            b.innerHTML = '<img src="/assets/wall.png" alt="mur" class="w-full h-full object-cover pointer-events-none" />';
        } else if (v === 'C') {
            b.innerHTML = '<img src="/assets/cushion.png" alt="coussin" class="w-full h-full object-cover pointer-events-none" />';
        } else if (v === 'D') {
            b.innerHTML = '<img src="/assets/door.png" alt="porte" class="w-full h-full object-contain pointer-events-none" /><span class="absolute w-1.5 h-1.5 bg-black rounded-full z-10 pointer-events-none" style="top: 2px; right: 2px;"></span>';
        } else if (v === 'T') {
            b.innerHTML = `<div class="w-full h-full flex items-center justify-center bg-orange-200 border border-orange-600 pointer-events-none" style="font-size: ${Math.max(11, Math.floor(cellPx * 0.55))}px;">💣</div>`;
        } else if (v === 'S') {
            b.innerHTML = `<div class="absolute inset-0.5 border border-black flex items-center justify-center font-bold text-white bg-emerald-600 pointer-events-none" style="font-size: ${Math.max(8, Math.floor(cellPx * 0.26))}px;">SPW</div>`;
        }

        const applyTool = () => {
            if (grid[y][x] !== tool) {
                grid[y][x] = tool;
                render();
            }
        };
        b.onpointerdown = (e) => { e.preventDefault(); isPainting = true; applyTool(); };
        b.onpointerenter = () => { if (isPainting) applyTool(); };
        boardEl.append(b);
    }));
    updateExport();
}

function updateExport() {
    const name = (document.querySelector('#mapname').value.trim().toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'ma_carte');
    output.value = `${name}: [\n${grid.map(row=>`    "${row.join('')}"`).join(',\n')}\n],`
}
document.querySelectorAll('.tool').forEach(b => {
    b.onclick = () => {
        function updateToolButtons() {
            document.querySelectorAll('.tool').forEach(btn => {
                const active = btn.dataset.tool === tool;
                btn.classList.toggle('bg-black', active);
                btn.classList.toggle('text-white', active);
                btn.classList.toggle('hover:bg-gray-200', !active);
            });
        }
        document.querySelectorAll('.tool').forEach(b => {
            b.onclick = () => { tool = b.dataset.tool; updateToolButtons(); };
        });
        updateToolButtons();
    }
});
document.querySelector('[data-tool="S"]').classList.add('active');
sizeEl.onchange = () => {
    const old = grid;
    size = Number(sizeEl.value);
    grid = blank(size);
    const offset = Math.floor((size - old.length) / 2);
    old.forEach((r, y) => r.forEach((v, x) => {
        if (y + offset >= 0 && y + offset < size && x + offset >= 0 && x + offset < size) grid[y + offset][x + offset] = v
    }));
    render()
};
document.querySelector('#clear').onclick = () => {
    grid = blank(size);
    render()
};
document.querySelector('#mapname').oninput = updateExport;
document.querySelector('#copy').onclick = async () => {
    if (!grid.flat().includes('S')) {
        document.querySelector('#status').textContent = 'Ajoute au moins un spawn avant de copier.';
        return
    }
    try {
        await navigator.clipboard.writeText(output.value);
        document.querySelector('#status').textContent = 'Bloc copié ! Colle-le dans ARENA_TEMPLATES.'
    } catch {
        output.select();
        document.querySelector('#status').textContent = 'Sélectionne le bloc puis copie-le (Ctrl+C).'
    }
};
grid = blank(size);
render();