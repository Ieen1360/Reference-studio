import express from "express";
import cors from "cors";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const TOKEN = process.env.RS_API_TOKEN;
const DATA_DIR = process.env.RS_DATA_DIR || path.join(__dirname, "data");
const DATA_FILE = path.join(DATA_DIR, "workspace.json");
if (!TOKEN || TOKEN.length < 24) {
  console.error("Defina RS_API_TOKEN com um segredo aleatório de pelo menos 24 caracteres.");
  process.exit(1);
}
await fs.mkdir(DATA_DIR, { recursive: true });

async function readWorkspace() {
  try { return JSON.parse(await fs.readFile(DATA_FILE, "utf8")); }
  catch (e) { if (e.code === "ENOENT") return { projects: [], active: null, view: "projects" }; throw e; }
}
async function writeWorkspace(data) {
  if (!data || !Array.isArray(data.projects)) throw new Error("Formato de workspace inválido.");
  const tmp = DATA_FILE + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(data), "utf8");
  await fs.rename(tmp, DATA_FILE);
}
function authorized(req) {
  const header = req.headers.authorization || "";
  const supplied = header.startsWith("Bearer ") ? header.slice(7) : "";
  const a = Buffer.from(supplied), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const app = express();
app.disable("x-powered-by");
app.use(cors({ origin: true, methods: ["GET","PUT","POST","OPTIONS"], allowedHeaders: ["Authorization","Content-Type","Mcp-Session-Id","Mcp-Protocol-Version","Last-Event-ID"] }));
app.use(express.json({ limit: "45mb" }));
app.get("/api/health", (req,res) => {
  if (!authorized(req)) return res.status(401).json({error:"Não autorizado"});
  res.json({ ok:true, name:"Reference Studio MCP", version:"0.1.0" });
});
app.get("/api/sync", async (req,res) => {
  if (!authorized(req)) return res.status(401).json({error:"Não autorizado"});
  try { res.json(await readWorkspace()); } catch { res.status(500).json({error:"Falha ao ler workspace"}); }
});
app.put("/api/sync", async (req,res) => {
  if (!authorized(req)) return res.status(401).json({error:"Não autorizado"});
  try {
    const data=req.body;
    if (!Array.isArray(data?.projects)) return res.status(400).json({error:"Workspace inválido"});
    const total=JSON.stringify(data).length;
    if (total > 40*1024*1024) return res.status(413).json({error:"Workspace excede 40 MB"});
    await writeWorkspace(data);
    res.json({ok:true,projects:data.projects.length});
  } catch (e) { res.status(400).json({error:e.message}); }
});

function createMcpServer() {
  const server = new McpServer({ name:"reference-studio", version:"0.1.0" });
  server.tool("list_projects", "Lista os projetos salvos no Reference Studio, com descrição e quantidade de referências.", {},
    async () => {
      const w=await readWorkspace();
      return { content:[{type:"text",text:JSON.stringify(w.projects.map(p=>({id:p.id,name:p.name,description:p.desc||"",reference_count:(p.items||[]).length})),null,2)}] };
    });
  server.tool("get_project", "Lê o briefing, as instruções e a lista de referências de um projeto. Use os IDs das referências para buscar imagens.", { project_id:z.string() },
    async ({project_id}) => {
      const w=await readWorkspace(), p=w.projects.find(x=>x.id===project_id);
      if(!p) return {isError:true,content:[{type:"text",text:"Projeto não encontrado."}]};
      const out={id:p.id,name:p.name,description:p.desc||"",instructions:p.notes||"",references:(p.items||[]).map(i=>({id:i.id,name:i.name,caption:i.caption||"",mime_type:i.type||"application/octet-stream",size:i.size||0}))};
      return {content:[{type:"text",text:JSON.stringify(out,null,2)}]};
    });
  server.tool("search_references", "Pesquisa referências por nome, legenda, tipo de arquivo ou nome do projeto.", { query:z.string().min(1) },
    async ({query}) => {
      const w=await readWorkspace(), q=query.toLocaleLowerCase("pt-BR"), hits=[];
      for(const p of w.projects) for(const i of (p.items||[])) {
        const hay=[p.name,p.desc,i.name,i.caption,i.type].join(" ").toLocaleLowerCase("pt-BR");
        if(hay.includes(q)) hits.push({project_id:p.id,project:p.name,reference_id:i.id,name:i.name,caption:i.caption||"",mime_type:i.type||""});
      }
      return {content:[{type:"text",text:JSON.stringify(hits.slice(0,100),null,2)}]};
    });
  server.tool("get_reference_image", "Obtém uma referência visual. Para imagens, retorna conteúdo de imagem que o modelo pode analisar; para outros arquivos, retorna metadados.", { project_id:z.string(), reference_id:z.string() },
    async ({project_id,reference_id}) => {
      const w=await readWorkspace(), p=w.projects.find(x=>x.id===project_id), item=p?.items?.find(x=>x.id===reference_id);
      if(!item) return {isError:true,content:[{type:"text",text:"Referência não encontrada."}]};
      const data=String(item.data||"");
      const match=data.match(/^data:([^;,]+);base64,([\s\S]+)$/);
      if(match && match[1].startsWith("image/")) {
        return {content:[{type:"text",text:`Referência: ${item.caption||item.name} (${item.name})`},{type:"image",data:match[2],mimeType:match[1]}]};
      }
      if(match && match[1].startsWith("video/")) return {content:[{type:"text",text:`Este item é um vídeo e não pode ser reproduzido por esta ferramenta de imagem. Arquivo: ${item.name}; tipo: ${match[1]}; tamanho: ${item.size||0} bytes.`}]};
      return {content:[{type:"text",text:`Arquivo: ${item.name}; tipo: ${item.type||"desconhecido"}; tamanho: ${item.size||0} bytes. Este formato não é uma imagem visual.`}]};
    });
  return server;
}

app.post("/mcp", async (req,res) => {
  if (!authorized(req)) return res.status(401).json({error:"Não autorizado"});
  try {
    const mcp=createMcpServer();
    const transport=new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    res.on("close",()=>transport.close());
    await mcp.connect(transport);
    await transport.handleRequest(req,res,req.body);
  } catch (e) {
    console.error("MCP request failed:",e);
    if(!res.headersSent) res.status(500).json({error:"Erro interno do MCP"});
  }
});
app.get("/mcp", (req,res)=>res.status(405).send("Use POST para MCP Streamable HTTP."));
app.delete("/mcp", (req,res)=>res.status(405).send("Servidor MCP sem sessão."));
app.listen(PORT,"0.0.0.0",()=>console.log(`Reference Studio MCP ouvindo na porta ${PORT}`));
