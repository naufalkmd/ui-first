<img src="https://r2cdn.perplexity.ai/pplx-full-logo-primary-dark%402x.png" style="height:64px;margin-right:32px"/>

# UI First VSCode Extension - Project Summary

**UI First** transforms natural language UI prompts into production-ready Tailwind apps via a visual-first, non-coder-friendly workflow in VSCode. Combines Replicate AI generation, GitHub Copilot automation, and live Tailwind previews.

## 🎯 Core Value Proposition

- **Non-coders**: Describe UI → get editable live previews → production Tailwind code
- **Cost-optimized**: Text specs first → optional Replicate images (~80% token savings)
- **Multi-AI**: MCP-compatible (Copilot, Claude, Codex)
- **Multi-page**: Auto-generates organized `ui-specs/` folder structure

## 🚀 4-Step User Workflow

### 1. **Visual Input** (What to Make)

```
Webview: "3-page dashboard app, glassmorphism theme"
Inspiration: [Drag Figma/PNG] or [Text: "blue gradient, metric cards"]
```

**→ Replicate**: `stable-diffusion-img2img` → `assets/dashboard.png`

### 2. **Auto-Generated Folder Structure**

```
ui-specs/01-dashboard/
├── live-preview.html      # Editable Tailwind starter matching image
├── assets/
│   ├── dashboard.png      # Replicate reference
│   └── dashboard.gif      # Optional animation
├── components.json        # Copilot-suggested utilities
└── README.md             # Page spec + navigation
```

### 3. **Live Preview Editing** (Non-Coder Friendly)

```
Dual-pane Webview:
[Live Render 👈 Click to Edit 👉 Properties]
🟦 Glass Cards    → Color picker, spacing slider
📊 Revenue Chart  → Component swap, theme toggle
```

**Safe edits**: No coding required—visual controls only.

### 4. **Production Code Generation**

```
@workspace Build Next.js + Tailwind app from ui-specs/
Match live-preview.html exactly + responsive + navigation
```

**→ Full app scaffold** (`src/pages/`, `components/`, Tailwind config)

## 🏗️ Technical Architecture

```
UI First Extension (TypeScript)
├── Webview UI (prompt form + live preview editor)
├── Replicate Client (stable-diffusion-img2img)
├── Copilot Chat Participant (@uiFirst)
├── MCP Server (multi-AI tools)
├── Folder Generator (ui-specs/ structure)
└── components.json Parser
```

## 💰 Cost Breakdown (3-Page App)

| Step            | Tool                | Cost                  |
| :-------------- | :------------------ | :-------------------- |
| Specs           | Copilot             | $0                    |
| Images          | Replicate (3 pages) | \$0.15                |
| Animations      | Optional            | \$0.30                |
| Code Gen        | Copilot             | \$0                   |
| **Total** |                     | **\$0.15-0.45** |

**vs Direct Replicate**: \$1.20+ (80% cheaper)

## ✨ Key Features

### **Non-Coder Controls**

```
✅ Color picker (blue → emerald)
✅ Theme toggle (glassmorphism/3D/neumorphic)  
✅ Component library (cards/charts/avatars)
✅ Spacing sliders
✅ Hover animation presets
```

### **Smart Defaults (`components.json`)**

```json
{
  "glassCard": "backdrop-blur-xl bg-white/10 border-white/20 rounded-3xl",
  "metricChart": "h-80 w-full bg-gradient-to-r from-blue-400 to-indigo-600",
  "themes": { "glassmorphism": ["glassCard", "softGlow"] }
}
```

### **Multi-AI MCP Tools**

```
@uiFirst generate_page(prompt, theme)
@uiFirst refine_design(image, style) 
@uiFirst list_components()
```

## 🎨 Sample Output (`ui-specs/01-dashboard/live-preview.html`)

```html
<div class="glass-card backdrop-blur-xl bg-white/10 border border-white/20 
            rounded-3xl p-8 shadow-2xl hover:shadow-3xl transition-all">
  <h2 class="text-2xl font-bold text-white mb-4">Users</h2>
  <p class="text-4xl font-black text-blue-300">1,234</p>
  <p class="text-emerald-400 font-medium">+12% vs last month</p>
</div>
```

## ⏱️ Development Timeline (Your Skills)

| Phase           | Tasks                            | Time                |
| :-------------- | :------------------------------- | :------------------ |
| MVP             | Webview + Replicate + Folder gen | 1 week              |
| Live Edit       | Color picker + sliders           | +3 days             |
| MCP             | Multi-AI tools                   | +2 days             |
| Polish          | Animations + Figma import        | +3 days             |
| **Total** |                                  | **2-3 weeks** |

**Easier than BlendPilot**: VSCode API << Blender bpy complexity.

## 🎯 Why Portfolio Gold

```
✅ Shows: VSCode extension dev + MCP + Replicate + Copilot
✅ Non-coder UX: Visual editing beats code-only tools
✅ Cost-aware: Text-first optimization
✅ Scalable: Multi-page app factory
✅ Modern stack: Tailwind + Next.js output
```

**Status**: Fully specced, production-ready architecture. Ready for `package.json` scaffold.

---

**Next**: Extension boilerplate or `components.json` parser?

<div align="center">⁂</div>
