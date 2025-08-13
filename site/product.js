// ---------------- Upload UI ----------------
const uploadContainer = document.querySelector('.hero-section > label');
let selectedFile = null;

function renderFilePreview(file) {
    uploadContainer.innerHTML = `
        <div class="file-preview">
        <div class="file-icon"><ion-icon name="document-outline"></ion-icon></div>
        <div class="file-details">
            <div class="file-name">${file.name}</div>
            <div class="file-size">${(file.size / 1024).toFixed(1)} KB</div>
        </div>
        <button id="remove-file" class="remove-btn"><ion-icon name="close-circle-outline"></ion-icon></button>
        </div>
    `;
}

function resetUploadBox() {
    uploadContainer.innerHTML = `
        <div class="upload-box">
        <input type="file" id="file-input" hidden>
        <div class="upload-icon"><ion-icon name="cloud-upload-outline"></ion-icon></div>
        <div class="upload-text">
            <strong>Drop your data file here</strong>
            <p id="p2">or click to browse • CSV, Excel files supported</p>
        </div>
        </div>
    `;
}

uploadContainer.addEventListener('click', (e) => {
    if (e.target.closest('#remove-file')) {
        e.preventDefault();
        selectedFile = null;
        resetUploadBox();
    }
});
uploadContainer.addEventListener('change', (e) => {
    if (e.target.matches('#file-input')) {
        const file = e.target.files?.[0];
        if (file) { selectedFile = file; renderFilePreview(file); }
    }
});

// ----------------  Chart + Render ----------------
const textInput   = document.querySelector('.text-bar-input');
const sendButton  = document.querySelector('.text-bar-icon');
const resultView  = document.querySelector('.result-screen');
const chartTarget = document.getElementById('chart');

function setLoading(on) {
    sendButton.disabled = on;
    sendButton.style.opacity = on ? 0.6 : 1;
    sendButton.style.pointerEvents = on ? 'none' : 'auto';
}

async function generateVisualization() {
    const prompt = textInput.value.trim();
    if (!prompt) return;
    if (!selectedFile) { alert('Please upload a CSV or Excel file first.'); return; }

    setLoading(true);
    chartTarget.innerHTML = '';
    resultView.classList.remove('hidden');
    resultView.scrollIntoView({ behavior: 'smooth', block: 'start' });

    try {
        const form = new FormData();
        form.append('file', selectedFile);
        form.append('prompt', prompt);

        // IMPORTANT: explicit API URL/port
        const res = await fetch('/viz', { method: 'POST', body: form });
        if (!res.ok) {
            let msg = `Server error: ${res.status}`;
            try { const j = await res.json(); if (j?.error) msg += ` – ${j.error}`; } catch {}
            throw new Error(msg);
        }
        const payload = await res.json(); // { spec, data? }

        const spec = payload.spec || {};
        // 1) Always override any data the model added
        if (payload.data) {
            delete spec.data;
            spec.data = { values: payload.data };
        }

        // 2) Force stacking off everywhere (common source of Infinity domains)
        function deStack(s) {
            if (s.encoding) {
                for (const ch of ["x", "y"]) {
                if (s.encoding[ch] && typeof s.encoding[ch] === "object") {
                    s.encoding[ch].stack = null;
                }
                }
        }

        for (const k of ["layer", "hconcat", "vconcat"]) {
            if (Array.isArray(s[k])) s[k].forEach(deStack);
        }
        if (s.facet && s.spec) deStack(s.spec);
        return s;
        }
        deStack(spec);

        // 3) Sensible defaults so charts aren't tiny
        spec.width ??= 900;
        spec.height ??= 500;

        console.log("Final spec sent to vega-embed:", spec);
        await vegaEmbed(chartTarget, spec, { actions: false });

    } catch (err) {
        console.error(err);
        chartTarget.innerHTML = `<p style="color:#f88">Failed to generate visualization. ${err.message}</p>`;
    } finally {
        setLoading(false);
    }
}

sendButton.addEventListener('click', generateVisualization);
textInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); generateVisualization(); }
});
