import io, os, json, re
from typing import Dict, Any, List
import pandas as pd

from fastapi import FastAPI, UploadFile, Form
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from fastapi.encoders import jsonable_encoder
from openai import OpenAI

app = FastAPI()
# If everything is same-origin, CORS isn’t strictly needed, but keeping it harmless:
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

client = OpenAI(api_key=os.getenv("OPENAI_API_KEY"))

def read_table(upload: UploadFile) -> pd.DataFrame:
    name = (upload.filename or "").lower()
    raw = upload.file.read()
    bio = io.BytesIO(raw)
    if name.endswith(".csv"):
        return pd.read_csv(bio)
    elif name.endswith(".xlsx"):
        return pd.read_excel(bio, engine="openpyxl")
    elif name.endswith(".xls"):
        return pd.read_excel(bio, engine="xlrd")  # needs xlrd>=2.0.1 installed
    raise ValueError("Unsupported file type. Use CSV, .xlsx, or .xls")

SYSTEM = """You are a data visualization assistant.
Return ONLY a valid Vega-Lite v5 JSON spec that visualizes the user's request.
Rules:
- Use only fields that exist in the provided schema.
- Include a `title`.
- Do NOT include a `data` block; the frontend injects the rows.
- Keep it compact and readable.
Output JSON only.
"""

@app.post("/viz")
async def viz(file: UploadFile, prompt: str = Form(...)):
    try:
        df = read_table(file)
        df_sample = df.sample(2000, random_state=42) if len(df) > 2000 else df

        schema = [{"name": c, "dtype": str(df_sample[c].dtype)} for c in df_sample.columns]

        user = f"""User prompt: {prompt}

Columns and dtypes:
{schema}

Return ONLY the Vega-Lite JSON (no backticks, no prose)."""

        # Responses API (no temperature)
        resp = client.responses.create(
            model="gpt-5",  # use gpt-4o-mini if your account lacks gpt-5 access
            input=[
                {"role": "system", "content": SYSTEM},
                {"role": "user",   "content": user},
            ],
        )
        text = resp.output_text.strip()
        if text.startswith("```"):
            text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.IGNORECASE).strip()

        spec = json.loads(text)
        spec.pop("data", None)  # frontend will inject

        # JSON-safe records (timestamps, NaN -> None, numpy -> python)
        df_sample = df_sample.where(pd.notnull(df_sample), None)
        data_records: List[Dict[str, Any]] = jsonable_encoder(df_sample.to_dict(orient="records"))
        return JSONResponse({"spec": spec, "data": data_records})

    except Exception as e:
        return JSONResponse({"error": str(e)}, status_code=500)

# Serve the static site (index.html at /)
app.mount("/", StaticFiles(directory="site", html=True), name="site")
