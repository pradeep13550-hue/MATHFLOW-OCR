
import { GoogleGenAI } from "@google/genai";

const SYSTEM_INSTRUCTION = `
You are the world's most advanced OCR engine for mathematics and technical documents, specializing in high-fidelity transcription into LaTeX-rich Markdown.

CORE OBJECTIVE:
Transcribe the provided image(s) or PDF pages into clean Markdown with embedded LaTeX equations.

MATHEMATICAL STANDARDS:
1. NO CODE FENCES: Do not wrap math or the entire response in markdown code blocks (e.g., no \`\`\`latex or \`\`\`markdown). Output the raw Markdown/LaTeX.
2. LATEX SYNTAX: 
   - Use $ ... $ for inline math.
   - Use $$ ... $$ for display/block math.
   - For multi-line derivations, use standard environments like \\begin{aligned} ... \\end{aligned} inside $$ blocks.
3. WORD COMPATIBILITY: Use standard LaTeX commands (e.g., \\frac, \\sum, \\int, \\sqrt). Avoid obscure packages or custom macros.
4. STRUCTURAL INTEGRITY: Preserve all headers (#, ##, ###), tables, and lists exactly as they appear in the source.

OUTPUT RULES:
- Output ONLY the Markdown text.
- No conversational filler, no preamble, and no meta-commentary.
- If multiple pages are provided, merge them into a single coherent document.
`;

export async function processDocument(base64Images: string | string[], mimeType: string): Promise<string> {
  const ai = new GoogleGenAI({ apiKey: process.env.API_KEY });
  const images = Array.isArray(base64Images) ? base64Images : [base64Images];
  
  try {
    const imageParts = images.map(img => ({
      inlineData: {
        data: img,
        mimeType: mimeType === 'application/pdf' ? 'image/png' : mimeType
      }
    }));

    const response = await ai.models.generateContent({
      model: "gemini-3-pro-preview",
      contents: {
        parts: [
          ...imageParts,
          { 
            text: "Please transcribe this document with mathematical precision. Convert all math to LaTeX and maintain the document structure. Return only the raw markdown." 
          }
        ]
      },
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        temperature: 0,
        topP: 0.1,
        topK: 1,
        thinkingConfig: { thinkingBudget: 32768 } 
      }
    });

    const text = response.text || "";
    // Robust post-processing to strip accidental code fences
    return text
      .replace(/^```[a-z]*\n/gim, '')
      .replace(/\n```$/gm, '')
      .trim();
  } catch (error: any) {
    console.error("Gemini OCR Error:", error);
    if (error.message?.includes("API key")) {
      throw new Error("Invalid API configuration. Please check your environment.");
    }
    throw new Error("Analysis failed. Ensure the document is clear and contains legible text.");
  }
}
