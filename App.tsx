
import React, { useState, useEffect, useRef } from 'react';
import { Layout } from './components/Layout';
import { 
  Upload, FileText, Download, Loader2, Image as ImageIcon, 
  CheckCircle, AlertCircle, Trash2, Copy, FilePlus, 
  History, Zap, Cpu, MousePointer2, ClipboardCheck, Layers, ChevronRight,
  Info, ExternalLink
} from 'lucide-react';
import { processDocument } from './services/gemini';
import { generateDocx } from './services/docxGenerator';
import { AppStatus, HistoryItem } from './types';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import * as pdfjs from 'pdfjs-dist';

// Configure PDF.js worker using the version from the import map
pdfjs.GlobalWorkerOptions.workerSrc = `https://esm.sh/pdfjs-dist@4.10.38/build/pdf.worker.min.mjs`;

const MAX_FILE_SIZE_MB = 15;
const MAX_FILE_SIZE = MAX_FILE_SIZE_MB * 1024 * 1024; // 15MB
const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

const App: React.FC = () => {
  const [status, setStatus] = useState<AppStatus>(AppStatus.IDLE);
  const [subStatus, setSubStatus] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string>('');
  const [previewImages, setPreviewImages] = useState<string[]>([]);
  const [fileName, setFileName] = useState<string>('');
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [showToast, setShowToast] = useState(false);
  
  const fileInputRef = useRef<HTMLInputElement>(null);

  /**
   * Scales images to ensure high resolution for OCR.
   * AI performs better on math when symbols are clearly defined.
   */
  const preprocessImage = async (file: File): Promise<string> => {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const img = new Image();
        img.onload = () => {
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d');
          if (!ctx) return reject(new Error('Canvas initialization failed. Please try again or use a different browser.'));

          // Target a resolution where the long edge is at least 2400px for high-fidelity math OCR
          const targetLongEdge = 2400;
          const currentLongEdge = Math.max(img.width, img.height);
          const scale = currentLongEdge < targetLongEdge ? targetLongEdge / currentLongEdge : 1;
          
          canvas.width = img.width * scale;
          canvas.height = img.height * scale;
          
          // Use high-quality scaling
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve(canvas.toDataURL('image/png'));
        };
        img.onerror = () => reject(new Error('Failed to load image for processing. The file might be corrupted.'));
        img.src = e.target?.result as string;
      };
      reader.onerror = () => reject(new Error('Failed to read the file. Please check file permissions.'));
      reader.readAsDataURL(file);
    });
  };

  const renderPdfToImages = async (file: File): Promise<string[]> => {
    setSubStatus('Rendering PDF pages...');
    const arrayBuffer = await file.arrayBuffer();
    const loadingTask = pdfjs.getDocument({ data: arrayBuffer });
    const pdf = await loadingTask.promise;
    
    const imagesData: string[] = [];
    const previewData: string[] = [];
    
    // Process first 3 pages
    const numPages = Math.min(pdf.numPages, 3);
    
    for (let i = 1; i <= numPages; i++) {
      const page = await pdf.getPage(i);
      const viewport = page.getViewport({ scale: 2.5 }); // Higher scale for math accuracy
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) continue;

      canvas.height = viewport.height;
      canvas.width = viewport.width;

      await (page as any).render({ 
        canvasContext: context, 
        viewport: viewport,
      }).promise;

      const dataUrl = canvas.toDataURL('image/png');
      imagesData.push(dataUrl.split(',')[1]);
      previewData.push(dataUrl);
      setPreviewImages([...previewData]);
    }
    return imagesData;
  };

  const processData = async (file: File) => {
    // Clear previous errors
    setError(null);

    if (!ALLOWED_TYPES.includes(file.type)) {
      setError(`Unsupported file type (${file.type}). Please use PNG, JPG, WebP, or PDF.`);
      return;
    }

    if (file.size > MAX_FILE_SIZE) {
      const sizeMB = (file.size / (1024 * 1024)).toFixed(1);
      setError(`File too large (${sizeMB}MB). Maximum allowed size is ${MAX_FILE_SIZE_MB}MB.`);
      return;
    }

    const baseName = file.name || `capture_${Date.now()}`;
    setFileName(baseName);
    setStatus(AppStatus.PROCESSING);
    setSubStatus('Optimizing image...');
    setPreviewImages([]);

    try {
      let imagesToProcess: string[] = [];
      let mimeType = 'image/png';

      if (file.type === 'application/pdf') {
        imagesToProcess = await renderPdfToImages(file);
      } else {
        const optimizedDataUrl = await preprocessImage(file);
        setPreviewImages([optimizedDataUrl]);
        imagesToProcess = [optimizedDataUrl.split(',')[1]];
      }

      setSubStatus('AI Reconstruction in progress...');
      const markdown = await processDocument(imagesToProcess, mimeType);
      
      setResult(markdown);
      setStatus(AppStatus.SUCCESS);
      
      setHistory(prev => [{
        id: Date.now().toString(),
        timestamp: Date.now(),
        content: markdown,
        fileName: baseName
      }, ...prev].slice(0, 20));

    } catch (err: any) {
      console.error(err);
      setStatus(AppStatus.ERROR);
      
      // Provide context-aware error messages
      if (err.message?.includes('API key')) {
        setError("API Key configuration error. Please ensure your API key is correctly set in the environment.");
      } else if (err.message?.includes('network') || err.message?.includes('Fetch')) {
        setError("Network connection issue. Please check your internet connection and try again.");
      } else {
        setError(err.message || "Extraction failed. Please try a clearer image or a smaller file.");
      }
    }
  };

  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) return;

      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith("image/") || items[i].type === 'application/pdf') {
          const file = items[i].getAsFile();
          if (file) processData(file);
          break;
        }
      }
    };

    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  const handleFileUpload = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (file) processData(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const downloadWordDoc = async () => {
    if (!result) return;
    const cleanName = fileName.replace(/\.[^/.]+$/, "");
    await generateDocx(result, cleanName);
  };

  const copyToClipboard = () => {
    navigator.clipboard.writeText(result);
    setShowToast(true);
    setTimeout(() => setShowToast(false), 2000);
  };

  const reset = () => {
    setStatus(AppStatus.IDLE);
    setResult('');
    setPreviewImages([]);
    setFileName('');
    setError(null);
    setSubStatus('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <Layout>
      <div className="max-w-7xl mx-auto px-4 py-8 sm:px-6 lg:px-8">
        
        {/* Toast Notification */}
        <div className={`fixed bottom-8 right-8 z-[100] transition-all duration-300 transform ${showToast ? 'translate-y-0 opacity-100' : 'translate-y-12 opacity-0'}`}>
          <div className="bg-slate-900 text-white px-6 py-3 rounded-xl shadow-2xl flex items-center space-x-3 border border-slate-700">
            <ClipboardCheck className="w-5 h-5 text-green-400" />
            <span className="font-medium">Markdown copied!</span>
          </div>
        </div>

        <div className="text-center mb-12">
          <h1 className="text-4xl font-black text-slate-900 tracking-tight sm:text-6xl bg-clip-text text-transparent bg-gradient-to-r from-slate-900 via-indigo-900 to-indigo-600">
            MathFlow OCR
          </h1>
          <p className="mt-4 text-xl text-slate-500 max-w-2xl mx-auto leading-relaxed font-medium">
            High-fidelity mathematical OCR. Transform screenshots into <span className="text-indigo-600 font-bold underline decoration-indigo-200 underline-offset-4">editable Word documents</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          
          {/* Controls Panel */}
          <div className="lg:col-span-4 space-y-8">
            <div className="bg-white rounded-[2rem] shadow-2xl shadow-indigo-100/50 border border-slate-100 p-8">
              <div className="flex items-center justify-between mb-8">
                <h2 className="text-xl font-black text-slate-800 flex items-center">
                  <Layers className="w-5 h-5 mr-3 text-indigo-500" />
                  Workspace
                </h2>
                <div className="flex items-center space-x-1 px-2 py-1 bg-indigo-50 text-indigo-600 rounded-lg">
                  <Zap className="w-3 h-3 fill-current" />
                  <span className="text-[10px] font-black uppercase tracking-widest">Enhanced</span>
                </div>
              </div>
              
              <div 
                onClick={() => status !== AppStatus.PROCESSING && fileInputRef.current?.click()}
                className={`
                  group relative border-2 border-dashed rounded-3xl p-10 transition-all cursor-pointer text-center
                  ${status === AppStatus.PROCESSING ? 'opacity-50 cursor-not-allowed border-indigo-200' : 'hover:border-indigo-400 hover:bg-indigo-50/30'}
                  ${error ? 'border-red-200 bg-red-50/50' : 'border-slate-200'}
                `}
              >
                <input 
                  type="file" 
                  ref={fileInputRef} 
                  className="hidden" 
                  accept="image/png, image/jpeg, image/webp, application/pdf"
                  onChange={handleFileUpload}
                />
                
                {status === AppStatus.PROCESSING ? (
                  <div className="space-y-6">
                    <div className="relative w-16 h-16 mx-auto flex items-center justify-center">
                        <Loader2 className="w-16 h-16 text-indigo-600 animate-spin absolute" />
                        <ImageIcon className="w-6 h-6 text-indigo-300" />
                    </div>
                    <div>
                      <p className="text-lg font-bold text-slate-700">Optimizing Image</p>
                      <p className="text-xs text-slate-400 font-bold uppercase mt-2 tracking-widest animate-pulse">{subStatus}</p>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="bg-indigo-600 p-5 rounded-2xl w-fit mx-auto shadow-xl shadow-indigo-200 group-hover:scale-105 transition-transform duration-300">
                      <Upload className="w-8 h-8 text-white" />
                    </div>
                    <div>
                      <p className="text-md font-black text-slate-800">Drop PDF or Images</p>
                      <p className="text-sm text-slate-400 mt-2">or press <kbd className="bg-slate-100 px-1.5 rounded border border-slate-200 font-bold text-slate-600">Ctrl+V</kbd> anywhere</p>
                    </div>
                  </div>
                )}
              </div>

              {error && (
                <div className="mt-8 p-5 bg-red-50 border border-red-100 rounded-2xl flex items-start space-x-4 animate-in slide-in-from-top-2">
                  <AlertCircle className="w-6 h-6 text-red-500 mt-0.5 flex-shrink-0" />
                  <div className="space-y-1">
                    <p className="text-sm text-red-800 leading-relaxed font-bold">Extraction Error</p>
                    <p className="text-xs text-red-700 leading-relaxed">{error}</p>
                  </div>
                </div>
              )}

              {previewImages.length > 0 && (
                <div className="mt-10 pt-8 border-t border-slate-100 animate-in fade-in duration-500">
                  <div className="flex items-center justify-between mb-4">
                    <p className="text-[10px] font-black text-slate-400 uppercase tracking-[0.2em]">Source Preview</p>
                    <button onClick={reset} className="text-[10px] font-black text-red-400 hover:text-red-600 uppercase tracking-widest">Clear</button>
                  </div>
                  
                  <div className="grid grid-cols-2 gap-3 max-h-60 overflow-y-auto custom-scrollbar p-1">
                    {previewImages.map((src, idx) => (
                      <div key={idx} className="relative rounded-2xl overflow-hidden border border-slate-200 aspect-[3/4] bg-slate-50 shadow-sm group hover:border-indigo-300 transition-colors">
                        <img src={src} alt={`Page ${idx + 1}`} className="w-full h-full object-cover" />
                        <div className="absolute top-2 right-2 bg-slate-900/80 text-white text-[8px] px-2 py-1 rounded-full font-black backdrop-blur-sm">
                          {idx + 1}
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-4 flex items-center text-[10px] text-slate-400 font-bold bg-slate-50 p-2.5 rounded-xl truncate border border-slate-100">
                    <FileText className="w-3 h-3 mr-2 text-indigo-400" />
                    {fileName}
                  </div>
                </div>
              )}
            </div>

            {/* History Card */}
            <div className="bg-white rounded-[2rem] shadow-xl shadow-slate-200/50 border border-slate-100 p-8">
              <h2 className="text-lg font-black mb-6 text-slate-800 flex items-center">
                <History className="w-5 h-5 mr-3 text-indigo-500" />
                History
              </h2>
              <div className="space-y-3 max-h-[300px] overflow-y-auto pr-2 custom-scrollbar">
                {history.length === 0 ? (
                  <div className="py-12 text-center opacity-40">
                    <FilePlus className="w-10 h-10 mx-auto text-slate-300 mb-2" />
                    <p className="text-xs font-bold text-slate-400 uppercase tracking-widest">No past items</p>
                  </div>
                ) : (
                  history.map(item => (
                    <div 
                      key={item.id} 
                      className="group p-4 rounded-2xl border border-slate-50 bg-slate-50/50 hover:bg-white hover:border-indigo-100 hover:shadow-lg hover:shadow-indigo-50/20 transition-all cursor-pointer" 
                      onClick={() => {
                        setResult(item.content);
                        setFileName(item.fileName);
                        setStatus(AppStatus.SUCCESS);
                        setError(null);
                    }}>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center space-x-3 overflow-hidden">
                          <div className="bg-white p-2 rounded-xl border border-slate-100 group-hover:bg-indigo-50 transition-colors">
                            <FileText className="w-4 h-4 text-slate-400 group-hover:text-indigo-600" />
                          </div>
                          <span className="text-xs font-bold text-slate-700 truncate">{item.fileName}</span>
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-300 group-hover:text-indigo-400 transition-colors" />
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {/* Result Panel */}
          <div className="lg:col-span-8">
            <div className="bg-white rounded-[2.5rem] shadow-2xl shadow-indigo-100/50 border border-slate-100 flex flex-col min-h-[850px] overflow-hidden">
              
              <div className="px-8 py-6 border-b border-slate-50 flex items-center justify-between bg-white/80 backdrop-blur-md sticky top-0 z-10">
                <div className="flex items-center space-x-4">
                  <h2 className="text-2xl font-black text-slate-800">Preview</h2>
                  {status === AppStatus.SUCCESS && (
                    <div className="flex items-center px-4 py-1.5 bg-emerald-50 text-emerald-600 text-[10px] font-black uppercase tracking-widest rounded-full border border-emerald-100 animate-in zoom-in">
                        <CheckCircle className="w-3 h-3 mr-2" /> Ready to export
                    </div>
                  )}
                </div>
                
                <div className="flex items-center space-x-3">
                  <button 
                    disabled={!result}
                    onClick={copyToClipboard}
                    className="flex items-center space-x-2 px-5 py-3 text-slate-600 font-bold text-sm bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all disabled:opacity-30 border border-transparent active:scale-95"
                  >
                    <Copy className="w-4 h-4" />
                    <span>Copy LaTeX</span>
                  </button>
                  <button 
                    disabled={!result}
                    onClick={downloadWordDoc}
                    className="flex items-center space-x-2 bg-indigo-600 text-white px-7 py-3 rounded-2xl text-sm font-black hover:bg-indigo-700 transition-all disabled:opacity-30 shadow-xl shadow-indigo-100 active:scale-95"
                  >
                    <Download className="w-4 h-4" />
                    <span>Download Word</span>
                  </button>
                </div>
              </div>

              <div className="flex-grow p-10 overflow-y-auto custom-scrollbar bg-[#fafafa]">
                {!result && status === AppStatus.IDLE && (
                  <div className="h-full flex flex-col items-center justify-center text-slate-300 space-y-10 animate-in fade-in duration-1000">
                    <div className="relative">
                        <div className="absolute -inset-16 bg-indigo-100 rounded-full blur-[60px] opacity-40 animate-pulse"></div>
                        <div className="relative bg-white p-12 rounded-[3.5rem] border border-slate-100 shadow-2xl">
                            <ImageIcon className="w-20 h-20 text-indigo-100" />
                        </div>
                    </div>
                    <div className="text-center space-y-4">
                        <p className="text-3xl font-black text-slate-900">Start Extraction</p>
                        <p className="text-md font-medium text-slate-500 max-w-sm mx-auto leading-relaxed">High-fidelity OCR with native Word output. Upload or paste to begin.</p>
                    </div>
                  </div>
                )}

                {status === AppStatus.PROCESSING && (
                  <div className="h-full flex flex-col items-center justify-center space-y-8">
                    <div className="relative flex items-center justify-center">
                        <div className="absolute w-40 h-40 bg-indigo-100 rounded-full animate-ping opacity-20"></div>
                        <div className="absolute w-28 h-28 bg-indigo-200 rounded-full animate-ping opacity-10"></div>
                        <Loader2 className="w-20 h-20 text-indigo-600 animate-spin" />
                    </div>
                    <div className="text-center">
                        <p className="text-2xl font-black text-slate-900 mb-2">Analyzing with AI</p>
                        <p className="text-sm font-bold text-indigo-500 uppercase tracking-[0.3em]">{subStatus}</p>
                    </div>
                  </div>
                )}

                {result && (
                  <div className="animate-in fade-in slide-in-from-bottom-12 duration-1000">
                    
                    {/* Word Tip Banner */}
                    <div className="mb-10 p-6 bg-gradient-to-br from-indigo-600 to-indigo-700 rounded-[2.5rem] flex items-center justify-between shadow-2xl shadow-indigo-200 border border-indigo-500/30 text-white relative overflow-hidden group">
                      <div className="absolute -right-8 -top-8 w-32 h-32 bg-white/10 rounded-full blur-2xl group-hover:bg-white/20 transition-all"></div>
                      <div className="flex items-center space-x-6 relative z-10">
                        <div className="bg-white/20 p-4 rounded-[1.5rem] backdrop-blur-md">
                          <Info className="w-7 h-7 text-white" />
                        </div>
                        <div>
                          <p className="text-xl font-black tracking-tight leading-none">Native Word Equations</p>
                          <p className="text-sm opacity-80 mt-2 font-medium">Math is exported as editable objects. Press <kbd className="bg-white/30 px-1.5 rounded font-black">Alt + =</kbd> in Word for full power.</p>
                        </div>
                      </div>
                      <a 
                        href="https://support.microsoft.com/en-us/office/write-an-equation-or-formula-1d01cabc-ceb1-458d-bc70-7f9737722702" 
                        target="_blank" 
                        rel="noreferrer"
                        className="bg-white text-indigo-600 px-5 py-3 rounded-2xl text-xs font-black hover:bg-indigo-50 transition-all flex items-center space-x-2 relative z-10 shadow-lg"
                      >
                        <span>Learn More</span>
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    </div>

                    <div className="prose prose-slate max-w-none math-preview mb-12">
                      <div className="bg-white rounded-[2.5rem] p-12 border border-slate-100 shadow-xl min-h-[400px]">
                          <ReactMarkdown
                            remarkPlugins={[remarkMath]}
                            rehypePlugins={[rehypeKatex]}
                            components={{
                                h1: ({node, ...props}) => <h1 className="text-4xl font-black text-slate-900 mb-10 pb-6 border-b-2 border-slate-50 tracking-tight" {...props} />,
                                h2: ({node, ...props}) => <h2 className="text-2xl font-black text-slate-800 mt-12 mb-6 tracking-tight" {...props} />,
                                p: ({node, ...props}) => <p className="mb-8 text-slate-700 text-lg leading-relaxed font-medium" {...props} />,
                                li: ({node, ...props}) => <li className="mb-4 text-slate-700 font-semibold" {...props} />,
                                blockquote: ({node, ...props}) => <blockquote className="border-l-8 border-indigo-100 pl-8 my-12 italic text-slate-500 font-bold bg-slate-50/50 py-4 rounded-r-2xl" {...props} />
                            }}
                          >
                          {result}
                          </ReactMarkdown>
                      </div>
                    </div>
                    
                    <div className="mt-16">
                        <div className="flex items-center justify-between mb-5 px-4">
                          <p className="text-[10px] font-black uppercase tracking-[0.4em] text-slate-400">Raw Document Markup</p>
                          <button onClick={copyToClipboard} className="text-xs font-black text-indigo-600 hover:text-indigo-700 transition-colors">Copy to clipboard</button>
                        </div>
                        <div className="relative group">
                          <div className="absolute -inset-1 bg-gradient-to-r from-indigo-500 to-purple-500 rounded-[2.5rem] blur opacity-10 group-hover:opacity-20 transition duration-1000"></div>
                          <pre className="relative bg-slate-900 text-indigo-100/90 p-12 rounded-[2.5rem] text-sm overflow-x-auto shadow-2xl border border-slate-800 font-mono leading-relaxed custom-scrollbar">
                              {result}
                          </pre>
                        </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </Layout>
  );
};

export default App;
