
import { Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Math, MathRun } from "docx";

/**
 * Advanced Markdown-to-Docx converter that transforms LaTeX into native Word Equation objects.
 */
export async function generateDocx(markdown: string, filename: string) {
  const lines = markdown.split("\n");
  const children: (Paragraph)[] = [];

  lines.forEach((line) => {
    const trimmed = line.trim();
    if (!trimmed) {
      children.push(new Paragraph({ spacing: { before: 120, after: 120 } }));
      return;
    }

    // Header Handling
    if (trimmed.startsWith("# ")) {
      children.push(new Paragraph({
        text: trimmed.replace("# ", ""),
        heading: HeadingLevel.HEADING_1,
        spacing: { before: 400, after: 200 },
      }));
      return;
    } 
    if (trimmed.startsWith("## ")) {
      children.push(new Paragraph({
        text: trimmed.replace("## ", ""),
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 300, after: 150 },
      }));
      return;
    }

    // Identify if the entire line is a block equation
    const isBlockEquation = trimmed.startsWith("$$") && trimmed.endsWith("$$");
    
    // Split the line into segments: Math, Bold, Italic, or Plain Text
    // The regex handles $...$ and $$...$$ with multiline support inside display math
    const parts = line.split(/(\$\$.*?\$\$|\$.*?\$|\*\*.*?\*\*|\*.*?\*)/gs);
    
    children.push(new Paragraph({
      alignment: isBlockEquation ? AlignmentType.CENTER : AlignmentType.LEFT,
      spacing: { line: 360, after: 120 },
      children: parts.map(part => {
        if (!part) return new TextRun("");

        // Display Math ($$ ... $$) -> Native Word Equation
        if (part.startsWith("$$") && part.endsWith("$$")) {
          const content = part.slice(2, -2).trim();
          return new Math({
            children: [
              new MathRun(content)
            ]
          });
        }

        // Inline Math ($ ... $) -> Native Word Equation
        if (part.startsWith("$") && part.endsWith("$")) {
          const content = part.slice(1, -1).trim();
          return new Math({
            children: [
              new MathRun(content)
            ]
          });
        }

        // Bold (** ... **)
        if (part.startsWith("**") && part.endsWith("**")) {
          return new TextRun({
            text: part.slice(2, -2),
            bold: true,
          });
        }

        // Italic (* ... *)
        if (part.startsWith("*") && part.endsWith("*")) {
          return new TextRun({
            text: part.slice(1, -1),
            italics: true,
          });
        }

        // Default Text
        return new TextRun({
          text: part,
          font: "Calibri",
        });
      }),
    }));
  });

  const doc = new Document({
    creator: "MathFlow OCR",
    title: filename,
    sections: [{
      properties: {
        page: {
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        },
      },
      children: children,
    }],
  });

  const blob = await Packer.toBlob(doc);
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  
  // Ensure the filename is sanitized and ends with .docx
  const safeFilename = filename.replace(/[^a-z0-9]/gi, '_').toLowerCase();
  link.download = safeFilename.endsWith('.docx') ? safeFilename : `${safeFilename}.docx`;
  
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}
