/*!
   RFview.js - RNA Framework Structure Viewer
   
   Author: Danny Incarnato [dincarnato@rnaframework.com]
   Note:   The main plotting functions for the Radiate layout were ported from 
           Yann Ponty's VARNA (https://github.com/yannponty/VARNA).
           The NAView layout was ported from Ivo Hofacker's adaptation of 
           Bruccoleri & Heinrich original algorithm
           (https://github.com/ViennaRNA/RNAcode/blob/master/librna/naview.c)
           and adapted to enable helix rotation in a Radiate-like fashion.
           Code auditing and bug fixing, as well as bundling of the JS into an 
           Electron app was done with the crucial aid of ClaudeAI
  
   Usage:  const viewer = new RFviewJS(containerElement, config);
 */

(function(global) {
	'use strict';
	// Constants (ported from VARNA Java source)
	const LOOP_DISTANCE = 40.0;
	const BASE_PAIR_DISTANCE = 65.0;
	const MULTILOOP_DISTANCE = 35.0;
	const BASE_RADIUS = 10.0;
	const BASE_R = 12;
	const MIN_SCALE = 0.02; // 2%
	const MAX_SCALE = 10; // 1000%
	const HYSTERESIS_EPSILON = 0.15;
	const HYSTERESIS_ATTRACTORS = [0, Math.PI / 4, Math.PI / 2, 3 * Math.PI / 4,
		Math.PI, 5 * Math.PI / 4, 3 * Math.PI / 2, 7 * Math.PI / 4
	];
	// Font stack of the base letters of Stockholm structures in the SVG export: Courier Bold when
	// the viewer has it, else Courier New, else any monospace. A plain "monospace" from the CSS
	// variable is widened to this list on export.
	const _SVG_MONO = "'Courier Bold', 'Courier New', monospace";
	const _svgFont = f => (!f || f.trim() === 'monospace') ? _SVG_MONO : f;
	// Layout algorithms: the toggle button cycles through them in this order
	const _LAYOUT_NEXT = { radiate: 'extradiate', extradiate: 'naview', naview: 'radiate' };
	const _LAYOUT_NAME = { radiate: 'Radiate', extradiate: 'Extended Radiate', naview: 'NAView' };
	const _LAYOUT_LETTER = { radiate: 'R', extradiate: 'E', naview: 'N' };
	const _LAYOUT_ALGOS = ['radiate', 'extradiate', 'naview'];
	const NS = 'http://www.w3.org/2000/svg';

	// Scoped CSS (injected once)
	const STYLE_ID = 'rfviewjs-css';

	// Structural CSS, all colors use var(--rv-*, fallback).
	// Fallback values match rfviewjs.css exactly, so appearance is identical
	// whether or not the external stylesheet is loaded.
	const CSS = `
a, a:visited, a:hover, a:active, a:focus {color: #656d76}
body {-webkit-touch-callout: none; -webkit-user-select: none; -khtml-user-select: none; -moz-user-select: none; -ms-user-select: none; user-select: none}
.rv{display:grid;grid-template-rows:auto 1fr auto;grid-template-columns:1fr;width:100%;height:100%;overflow:hidden;position:relative;box-sizing:border-box;background:var(--rv-bg,#ffffff);color:var(--rv-text,#1f2328);--rv-bg:#ffffff;--rv-surface:#f6f8fa;--rv-border:#d0d7de;--rv-text:#1f2328;--rv-muted:#656d76;--rv-accent:#0969da;--rv-accent2:#2da44e;--rv-accent3:#8250df;--rv-error:#cf222e;--rv-backbone:#1f2328;--rv-backbone-width:2;--rv-backbone-stretch-width:6;--rv-basepair:#1f2328;--rv-basepair-width:2.2;--rv-pseudopair:#1f2328;--rv-pseudopair-width:2;--rv-noncanon-dot-r:4.5;--rv-pair-break:#ef4444;--rv-pair-form:#22c55e;--rv-base-fill:#eaeef2;--rv-base-stroke:#1f2328;--rv-base-stroke-width:2;--rv-base-hover:#bbd4f0;--rv-base-label-color:#1f2328;--rv-base-label-font:monospace;--rv-base-label-font-size:13;--rv-base-index-color:#656d76;--rv-base-index-font:monospace;--rv-base-index-font-size:12;--rv-base-radius:11;--rv-base-index-offset:26;--rv-rot-line:#0969da80;--rv-rot-ring:#0969da20;--rv-pair-annot-opacity:0.5;--rv-pair-annot-stroke-width:1.5;--rv-pair-annot-padding:16;--rv-helix-annot-padding:25;--rv-helix-annot-opacity:0.5;--rv-helix-annot-color:#aff0a8;--rv-annot-label-font-size:12;--rv-inset-hover-glow:8px}
.rv *{box-sizing:border-box}
.rv-toolbar{display:flex;align-items:center;justify-content:center;gap:4px;padding:6px 10px;border-bottom:1px solid var(--rv-border,#d0d7de);background:var(--rv-bg,#ffffff);flex-wrap:wrap}
.rv-btn-label{display:none}
.rv-btn{display:inline-flex;align-items:center;justify-content:center;gap:5px;padding:6px 8px;border-radius:6px;border:1px solid var(--rv-border,#d0d7de);background:var(--rv-surface,#f6f8fa);color:var(--rv-text,#1f2328);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:14px;cursor:pointer;transition:background .15s,border-color .15s;user-select:none;position:relative}
.rv-btn:hover{background:var(--rv-base-hover,#bbd4f0);border-color:var(--rv-accent,#0969da)}
.rv-btn:active{background:var(--rv-border,#d0d7de)}
.rv-btn-primary{background:color-mix(in srgb,var(--rv-accent3,#7c3aed) 12%,transparent);border-color:color-mix(in srgb,var(--rv-accent3,#7c3aed) 40%,transparent);color:var(--rv-accent3,#a78bfa)}
.rv-btn-primary:hover{background:color-mix(in srgb,var(--rv-accent3,#7c3aed) 22%,transparent);border-color:var(--rv-accent3,#a78bfa)}
.rv-tsep{width:1px;height:24px;background:var(--rv-border,#d0d7de);margin:0 4px;flex-shrink:0}
.rv-zoom-lbl{font-family:monospace;font-size:13px;color:var(--rv-muted,#656d76);min-width:46px;text-align:center}
.rv-canvas{overflow:hidden;position:relative;cursor:grab;background:var(--rv-bg,#ffffff);min-height:0}
.rv-canvas.rv--drop-hover{outline:2px dashed var(--rv-accent,#0969da);outline-offset:-2px}
.rv-canvas.grabbing{cursor:grabbing}
.rv-canvas.rotating{cursor:crosshair}
.rv-canvas.rv-cut,.rv-canvas.rv-cut *{cursor:url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><g fill="none" stroke="%23ffffff" stroke-width="3.6" stroke-linecap="round"><circle cx="6" cy="17" r="3"/><circle cx="16" cy="17" r="3"/><path d="M8 14.8 17 3M14 14.8 5 3"/></g><g fill="none" stroke="%23111111" stroke-width="1.7" stroke-linecap="round"><circle cx="6" cy="17" r="3"/><circle cx="16" cy="17" r="3"/><path d="M8 14.8 17 3M14 14.8 5 3"/></g></svg>') 11 9,crosshair}
.rv-svg{width:100%;height:100%;display:block}
.rv-backbone{stroke:var(--rv-backbone,#000);stroke-width:var(--rv-backbone-width,2);fill:none;stroke-linecap:round}
.rv-backbone.rv--stretched{stroke-width:var(--rv-backbone-stretch-width,6)}
.rv-basepair{stroke:var(--rv-basepair,#000);stroke-width:var(--rv-basepair-width,2.2);fill:none;stroke-linecap:round}
.rv-bp-dot{fill:var(--rv-basepair,#000);stroke:none}
.rv-bp-noncanon{fill:var(--rv-noncanon-dot,var(--rv-basepair,#000));stroke:none}
.rv-lw{stroke:var(--rv-basepair,#000);stroke-width:var(--rv-basepair-width,2.2);stroke-linejoin:round}
.rv-lw-cis{fill:var(--rv-basepair,#000)}
.rv-lw-trans{fill:var(--rv-bg,#fff)}
.rv-lw-extra{stroke:var(--rv-basepair,#000);stroke-width:1.4;fill:none;stroke-dasharray:4 3;opacity:.8}
.rv-pseudopair{stroke:var(--rv-pseudopair,#1f2328);stroke-width:var(--rv-pseudopair-width,2);fill:none;stroke-linecap:round;stroke-dasharray:5 3}
.rv-aln-legend{display:none;position:absolute;bottom:16px;right:16px;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:8px;padding:8px 12px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;font-size:13px;color:var(--rv-text,#1f2328);pointer-events:none;z-index:5;white-space:nowrap}
.rv-aln-legend *{pointer-events:none}
.rv-aln-legend.rv-visible{display:block}
.rv-aln-legend-cols{display:flex;gap:16px}
.rv-aln-legend-col{display:flex;flex-direction:column;gap:3px}
.rv-aln-legend-hdr{font-size:12px;font-weight:700;color:var(--rv-muted,#656d76);margin-bottom:2px;text-transform:uppercase;letter-spacing:.05em}
.rv-aln-legend-row{display:flex;align-items:center;gap:5px}
.rv-base-circle{stroke:var(--rv-base-stroke,#000);stroke-width:var(--rv-base-stroke-width,2);fill:var(--rv-base-fill,#eee);cursor:pointer;transition:fill .1s}
.rv-base-circle:hover{fill:var(--rv-base-hover,#ccc)}
.rv-selected>circle{stroke:var(--rv-accent,#0969da)!important;stroke-width:3!important}
.rv-base-label{font-family:var(--rv-base-label-font,monospace);font-size:var(--rv-base-label-font-size,16px);fill:var(--rv-base-label-color,#1f2328);text-anchor:middle;dominant-baseline:central;pointer-events:none;user-select:none}
.rv-base-index{font-family:var(--rv-base-index-font,monospace);font-size:var(--rv-base-index-font-size,16px);fill:var(--rv-base-index-color,#656d76);text-anchor:middle;dominant-baseline:central;pointer-events:none;user-select:none}
/* Configurable base geometry
   --rv-base-radius: visual radius of the nucleotide circles (default 11, unitless SVG)
   --rv-base-index-offset: extra clearance beyond the circle edge for index labels (default 26)
   Pair annotation boxes
   --rv-noncanon-dot-r:4.5 - non-canonical base-pair dot radius
   --rv-pair-annot-opacity - annotation box fill opacity (declared in .rv{})
   --rv-pair-annot-stroke-width - annotation box border width (declared in .rv{})
   --rv-pair-annot-padding - annotation box padding in scene units (declared in .rv{})
*/
.rv-pk-panels{position:absolute;top:52px;left:16px;display:flex;flex-direction:column;gap:8px;pointer-events:none;z-index:10}
.rv-pk-panel{flex-shrink:0;width:var(--rv-inset-max-width,120px);min-width:var(--rv-inset-min-width,80px);background:var(--rv-bg,#ffffff);border:1px solid var(--rv-border,#d0d7de);border-radius:8px;padding:8px 10px;pointer-events:all;cursor:default;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif}
.rv-pk-panel svg{display:block;width:100%;height:auto}
.rv-pk-panel h4{overflow-wrap:anywhere;font-size:12px;color:var(--rv-muted,#656d76);margin:0 0 12px;text-transform:uppercase;letter-spacing:.05em;font-weight:600}
.rv-pal-legend{position:absolute;top:52px;right:16px;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:8px;padding:10px 14px;font-size:13px;display:none;color:var(--rv-text,#1f2328);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;min-width:120px;z-index:10}
.rv-prob-legend{top:auto;bottom:16px;right:auto;left:16px}
.rv-pal-legend h4{font-size:12px;color:var(--rv-muted,#656d76);margin:0 0 6px;text-transform:uppercase;letter-spacing:.05em}
.rv-pal-entry{display:flex;align-items:center;gap:7px;margin:2px 0}
.rv-pal-swatch{width:20px;height:11px;border-radius:3px;flex-shrink:0;border:1px solid rgba(0,0,0,.15);opacity:var(--rv-pair-annot-opacity,0.5)}
.rv-pal-key{font-size:13px}
.rv-lw-legend{position:absolute;bottom:16px;right:16px;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:8px;padding:8px 12px;font-size:12px;display:none;color:var(--rv-text,#1f2328);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;z-index:10;line-height:1.5}
.rv-lw-legend.rv-visible{display:block}
.rv-lw-legend div{display:flex;align-items:center;gap:7px;white-space:nowrap}
.rv-lw-legend svg{flex-shrink:0}
.rv-outline-legend{position:absolute;top:52px;right:16px;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:8px;padding:10px 14px;font-size:13px;display:none;color:var(--rv-text,#1f2328);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;min-width:120px;z-index:10}
.rv-outline-entry{display:flex;align-items:center;gap:7px;margin:2px 0}
.rv-outline-swatch{width:20px;height:11px;border-radius:3px;flex-shrink:0;border:1px solid rgba(0,0,0,.15)}
.rv-outline-bar{position:absolute;top:52px;left:16px;display:none;align-items:center;gap:8px;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:8px;padding:6px 10px;font-size:12px;color:var(--rv-text,#1f2328);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;z-index:10;max-width:calc(100% - 32px);box-sizing:border-box}
.rv-outline-bar.rv-visible{display:flex}
.rv-outline-bar input[type=color]{width:28px;height:22px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;padding:1px 2px;cursor:pointer;background:none;flex-shrink:0}
.rv-outline-hint,.rv-outline-to{color:var(--rv-muted,#656d76);white-space:nowrap}
.rv-outline-bar button{font-size:12px;color:var(--rv-accent,#0969da);background:none;border:1px solid var(--rv-border,#d0d7de);border-radius:5px;padding:2px 8px;cursor:pointer;font-family:inherit;white-space:nowrap}
.rv-outline-bar button:disabled{color:var(--rv-muted,#656d76);cursor:default;opacity:.6}
.rv-outline-bar select{font-size:12px;font-family:inherit;color:var(--rv-text,#1f2328);background:var(--rv-bg,#fff);border:1px solid var(--rv-border,#d0d7de);border-radius:5px;padding:2px 4px;max-width:160px;cursor:pointer}
.rv-outline-bar input[type=color]:disabled{opacity:.35;cursor:default}
.rv--outline .rv-legend,.rv--outline .rv-pal-legend,.rv--outline .rv-aln-legend,.rv--outline .rv-pk-panels{display:none!important}
.rv-outline-hit{cursor:crosshair}
.rv-outline-handle{pointer-events:all;cursor:grab}
.rv-outline-row{display:flex;align-items:center;gap:5px;margin-bottom:5px}
.rv-outline-name{flex:1;min-width:0;padding:3px 5px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;font-size:13px;font-family:inherit;background:var(--rv-bg,#fff);color:var(--rv-text,#1f2328)}
.rv-outline-row .rv-stop-val{width:62px;box-sizing:border-box;-moz-appearance:textfield}
.rv-outline-row .rv-stop-val::-webkit-inner-spin-button,.rv-outline-row .rv-stop-val::-webkit-outer-spin-button{-webkit-appearance:none;margin:0}
.rv-outline-row input[type=color]{width:30px;height:24px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;padding:1px 2px;cursor:pointer;background:none;flex-shrink:0}
.rv-outline-cols{display:flex;gap:5px;font-size:11px;color:var(--rv-muted,#656d76);margin:8px 0 3px}
.rv-outline-cols span:first-child{flex:1}
.rv-outline-cols .rv-outline-col-n{width:62px;padding:0 5px;box-sizing:border-box}
.rv-outline-empty{font-size:12px;color:var(--rv-muted,#656d76);margin:4px 0}
.rv-outline-sub{flex:1;min-width:0;font-size:11px;color:var(--rv-muted,#656d76);padding-left:8px;white-space:nowrap}
.rv-outline-row .rv-outline-addr{border:none;background:none;cursor:pointer;color:var(--rv-accent,#0969da);font-size:16px;padding:0 3px;line-height:1;width:22px;flex-shrink:0}
.rv-outline-row .rv-outline-gap{width:22px;flex-shrink:0}
.rv-tooltip{position:absolute;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:6px;padding:6px 10px;font-family:monospace;font-size:13px;color:var(--rv-text,#1f2328);pointer-events:none;display:none;z-index:100;max-width:200px;line-height:1.6}
.rv-legend{position:absolute;bottom:16px;right:16px;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:8px;padding:10px 14px;font-size:13px;display:none;min-width:160px;color:var(--rv-text,#1f2328);font-family:'Helvetica Neue', Helvetica, Arial, sans-serif;}
.rv-legend h4{font-size:12px;color:var(--rv-muted,#656d76);margin:0 0 6px;text-transform:uppercase;letter-spacing:.05em}
.rv-prob-legend-labels{display:flex;justify-content:space-between;color:var(--rv-muted,#656d76);font-size:11px;font-family:monospace}
.rv-legend-gradient{height:10px;border-radius:4px;margin-bottom:4px}
.rv-legend-labels{position:relative;height:16px;margin-top:3px;color:var(--rv-muted,#656d76);font-size:11px;font-family:monospace;overflow:visible}
.rv-legend-nan{display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11px;font-family:monospace;color:var(--rv-muted,#656d76)}
.rv-legend-nan-swatch{width:18px;height:9px;border-radius:2px;flex-shrink:0}
.rv-statusbar{padding:4px 18px;border-top:1px solid var(--rv-border,#d0d7de);background:var(--rv-surface,#f6f8fa);font-family:monospace;font-size:12px;color:var(--rv-muted,#656d76);display:flex;gap:18px}
.rv-statusbar span{display:inline-flex;align-items:center;gap:4px}
.rv-sb-seqview{cursor:pointer;color:var(--rv-accent,#0969da);text-decoration:underline;text-underline-offset:2px}
.rv-sb-mark,.rv-sb-relax{cursor:pointer;color:var(--rv-accent,#0969da);text-decoration:underline;text-underline-offset:2px}
.rv-sb-clash{color:var(--rv-error,#cf222e)}
.rv-clash>circle.rv-base-circle{stroke:var(--rv-error,#cf222e)!important;stroke-width:2.5!important}
.rv-seqview{position:absolute;left:0;right:0;bottom:0;max-height:34%;overflow:auto;background:var(--rv-surface,#f6f8fa);border-top:1px solid var(--rv-border,#d0d7de);font-family:monospace;font-size:13px;line-height:1.4;padding:6px 10px;white-space:pre;display:none;user-select:none;z-index:300}
.rv-seqview.rv-visible{display:block}
.rv-seq-ruler{color:var(--rv-muted,#656d76)}
.rv-seq-ch{color:var(--rv-text,#1f2328);cursor:pointer}
.rv-seq-ch.rv-seq-skip{opacity:.35}
.rv-seq-ch.rv-seq-sel{background:var(--rv-accent,#0969da);color:#fff!important}
.rv-dot{width:6px;height:6px;border-radius:50%;background:var(--rv-accent2,#1a7f37);flex-shrink:0}
.rv-btn-toggle.rv--active{background:color-mix(in srgb,var(--rv-accent,#0969da) 10%,transparent);border-color:var(--rv-accent,#0969da);color:var(--rv-accent,#0969da)}
.rv-btn-layout{font-family:monospace;font-weight:700;letter-spacing:0}
.rv-rot-ring{pointer-events:none;display:none}
.rv-rot-ring circle{fill:none;stroke:var(--rv-rot-ring,#0969da30);stroke-width:1;stroke-dasharray:4 3}
.rv-rot-ring line{stroke:var(--rv-rot-line,#0969da80);stroke-width:1}
.rv-hinge{fill:var(--rv-bg,#fff);stroke:var(--rv-accent,#0969da);stroke-width:1.6;pointer-events:all;cursor:move}
.rv-sel-ui{pointer-events:none}
.rv-sel-box{fill:none;stroke:var(--rv-accent,#0969da);stroke-dasharray:5 4;opacity:.8}
.rv-rotatable,.rv-rotatable *{cursor:url('data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22"><g fill="none" stroke="%23ffffff" stroke-width="3.6" stroke-linecap="round"><path d="M7.17 5.75A6.5 6.5 0 1 1 9.52 17.33"/></g><polygon points="6.99,16.74 9.11,19.08 9.93,15.58" fill="%23ffffff" stroke="%23ffffff" stroke-width="2.6" stroke-linejoin="round"/><g fill="none" stroke="%23111111" stroke-width="1.8" stroke-linecap="round"><path d="M7.17 5.75A6.5 6.5 0 1 1 9.52 17.33"/></g><polygon points="6.99,16.74 9.11,19.08 9.93,15.58" fill="%23111111"/></svg>') 11 11,grab}
.rv-sel-rot{fill:var(--rv-bg,#fff);stroke:var(--rv-accent,#0969da);pointer-events:all;cursor:grab}
.rv-sel-straight{fill:var(--rv-bg,#fff);stroke:var(--rv-accent,#0969da);pointer-events:all;cursor:pointer}
.rv-sel-move{fill:var(--rv-bg,#fff);stroke:var(--rv-accent,#0969da);pointer-events:all;cursor:move}
.rv-sel-move-ico{fill:var(--rv-accent,#0969da);stroke:none;pointer-events:none}
.rv-sel-rot-arrow{fill:none;stroke:var(--rv-accent,#0969da);stroke-linecap:round}
.rv-sel-rot-head{fill:var(--rv-accent,#0969da);stroke:none}
.rv-sel-pivot{fill:color-mix(in srgb,var(--rv-accent,#0969da) 12%,transparent);stroke:var(--rv-accent,#0969da);stroke-dasharray:3 2;pointer-events:all;cursor:move}
.rv-sel-pivot-dot{fill:var(--rv-accent,#0969da);stroke:none}
.rv-loading{display:none;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:10px;padding:20px 28px;text-align:center;z-index:400;pointer-events:none;box-shadow:0 8px 32px rgba(0,0,0,.25);min-width:180px;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif}
.rv-loading.rv-visible{display:block}
.rv-loading-spinner{display:inline-block;width:22px;height:22px;border:3px solid var(--rv-border,#d0d7de);border-top-color:var(--rv-accent,#0969da);border-radius:50%;animation:rv-spin .8s linear infinite;margin-bottom:8px}
.rv-loading-msg{font-size:13px;color:var(--rv-muted,#656d76)}@keyframes rv-spin{to{transform:rotate(360deg)}}
.rv-error{display:none;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-error-border,#cf222e60);border-radius:8px;padding:14px 20px;color:var(--rv-error,#cf222e);font-family:monospace;font-size:19px;text-align:center;max-width:70%;pointer-events:none;line-height:1.6}.rv-error-dialog{display:none;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:10px;padding:0;z-index:300;min-width:280px;max-width:min(420px,80%);max-height:80%;box-shadow:0 8px 32px rgba(0,0,0,.18);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif}
.rv-error-dialog.rv-visible{display:flex;flex-direction:column}
.rv-error-dialog-hdr{display:flex;align-items:center;justify-content:space-between;padding:14px 16px 10px;border-bottom:1px solid var(--rv-border,#d0d7de)}
.rv-error-dialog-hdr h3{margin:0;font-weight:600;color:var(--rv-error,#cf222e)}
.rv-error-dialog-body{padding:14px 16px;font-size:13px;color:var(--rv-text,#1f2328);line-height:1.5;white-space:pre-wrap;overflow-y:auto;flex:1}
.rv-error-dialog-foot{padding:0 16px 14px;display:flex;justify-content:flex-end}
/* Toolbar position: bottom */
.rv--toolbar-bottom{grid-template-rows:1fr auto auto}
.rv--toolbar-bottom .rv-toolbar{border-bottom:none;border-top:1px solid var(--rv-border,#d0d7de);grid-row:2}
.rv--toolbar-bottom .rv-canvas{grid-row:1}
.rv--toolbar-bottom .rv-statusbar{grid-row:3}
/* Toolbar position: left */
.rv--toolbar-left{grid-template-rows:1fr auto;grid-template-columns:auto 1fr}
.rv--toolbar-left .rv-toolbar{grid-row:1/3;grid-column:1;flex-direction:column;align-items:center;justify-content:center;border-bottom:none;border-right:1px solid var(--rv-border,#d0d7de);padding:8px 6px}
.rv--toolbar-left .rv-canvas{grid-row:1;grid-column:2}
.rv--toolbar-left .rv-statusbar{grid-row:2;grid-column:2}
/* Toolbar position: right */
.rv--toolbar-right{grid-template-rows:1fr auto;grid-template-columns:1fr auto}
.rv--toolbar-right .rv-toolbar{grid-row:1/3;grid-column:2;flex-direction:column;align-items:center;justify-content:center;border-bottom:none;border-left:1px solid var(--rv-border,#d0d7de);padding:8px 6px}
.rv--toolbar-right .rv-canvas{grid-row:1;grid-column:1}
.rv--toolbar-right .rv-statusbar{grid-row:2;grid-column:1}
/* Vertical toolbar adjustments */
.rv--toolbar-left .rv-tsep,.rv--toolbar-right .rv-tsep{width:auto;height:1px;margin:4px 0;align-self:stretch}
.rv--toolbar-left .rv-zoom-lbl,.rv--toolbar-right .rv-zoom-lbl{width:44px;min-width:44px;text-align:center;padding:2px 0;font-size:11px}
.rv--toolbar-left .rv-toolbar,.rv--toolbar-right .rv-toolbar{min-width:56px}
.rv--toolbar-left .rv-btn,.rv--toolbar-right .rv-btn{padding:7px}
.rv--toolbar-left .rv-toolbar.rv--compact,.rv--toolbar-right .rv-toolbar.rv--compact{gap:2px;padding:6px 4px}
.rv--toolbar-left .rv-toolbar.rv--compact .rv-btn,.rv--toolbar-right .rv-toolbar.rv--compact .rv-btn{padding:4px}
.rv--toolbar-left .rv-toolbar.rv--compact .rv-tsep,.rv--toolbar-right .rv-toolbar.rv--compact .rv-tsep{margin:2px 0}
.rv--toolbar-left .rv-toolbar.rv--compact .rv-zoom-lbl,.rv--toolbar-right .rv-toolbar.rv--compact .rv-zoom-lbl{padding:0}
/* Tooltips for vertical toolbars */
.rv-toolbar .rv-btn::after{content:attr(title);position:absolute;top:50%;transform:translateY(-50%);background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);color:var(--rv-text,#1f2328);border-radius:5px;padding:4px 9px;font-size:13px;font-weight:normal;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .15s;z-index:200;box-shadow:0 2px 8px rgba(0,0,0,.4);left:50%;transform:translateX(-50%);top:calc(100% + 7px)}
.rv--toolbar-bottom .rv-btn::after{top:auto;bottom:calc(100% + 7px)}
.rv-toolbar .rv-btn:hover::after{opacity:1}
.rv--toolbar-left .rv-btn::after{content:attr(title);position:absolute;top:50%;transform:translateY(-50%);background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);color:var(--rv-text,#1f2328);border-radius:5px;padding:4px 9px;font-size:13px;font-weight:normal;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;white-space:nowrap;opacity:0;pointer-events:none;transition:opacity .15s;z-index:200;box-shadow:0 2px 8px rgba(0,0,0,.4)}
.rv--toolbar-left  .rv-btn:hover::after{left:calc(100% + 10px);opacity:1}
.rv--toolbar-right .rv-btn:hover::after{right:calc(100% + 10px);opacity:1}
/* Structure switcher */
.rv-struct-wrap{display:none;position:absolute;top:10px;left:50%;transform:translateX(-50%);z-index:20;align-items:center;gap:4px;max-width:calc(100% - 32px);overflow:visible}
.rv-struct-wrap.rv-visible{display:flex}
.rv-struct-bar{display:flex;flex:1;min-width:0;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:999px;padding:3px;gap:2px;overflow-x:auto;box-shadow:0 4px 16px rgba(0,0,0,.4);flex-shrink:1;scrollbar-width:none}
.rv-struct-bar::-webkit-scrollbar{display:none}
.rv-struct-arrow{border:none;background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:50%;width:26px;height:26px;display:flex;align-items:center;justify-content:center;cursor:pointer;color:var(--rv-text,#1f2328);flex-shrink:0;box-shadow:0 2px 8px rgba(0,0,0,.25);padding:0;transition:opacity .15s}
.rv-struct-arrow:hover{background:var(--rv-base-hover,#bbd4f0)}
.rv-struct-arrow:disabled{opacity:.3;cursor:default}
.rv-struct-pill{border:none;background:transparent;color:var(--rv-muted,#656d76);padding:5px 16px;border-radius:999px;font-size:13px;font-family:monospace;cursor:pointer;white-space:nowrap;transition:background .15s,color .15s;flex-shrink:0}
.rv-struct-pill:hover:not(.rv--active){background:var(--rv-base-hover,#bbd4f0);color:var(--rv-text,#1f2328)}
.rv-struct-bar.rv--animating{opacity:.5;pointer-events:none}
.rv-struct-pill.rv--active{background:var(--rv-accent,#0969da);color:#fff;font-weight:600}
.rv-struct-pill.rv--dragging{opacity:.4}
.rv-struct-pill.rv--drop-before{box-shadow:-3px 0 0 var(--rv-accent,#0969da)}
.rv-struct-pill.rv--drop-after{box-shadow:3px 0 0 var(--rv-accent,#0969da)}
/* Upload panel */
.rv-upload-panel,.rv-manual-panel,.rv-rfam-panel{display:none;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:12px;padding:20px;z-index:200;min-width:340px;max-width:min(460px,80%);max-height:80%;overflow-y:auto;box-shadow:0 8px 32px rgba(0,0,0,.15);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif}
.rv-upload-panel.rv-visible,.rv-manual-panel.rv-visible,.rv-rfam-panel.rv-visible{display:block}
.rv-rfam-input{width:100%;box-sizing:border-box;font-family:monospace;font-size:13px;padding:6px 8px;border:1px solid var(--rv-border,#d0d7de);border-radius:6px;background:var(--rv-bg,#fff);color:var(--rv-text,#1f2328);outline:none;display:block;margin-top:4px}
.rv-rfam-spinner{display:none;text-align:center;padding:8px 0;font-size:12px;color:var(--rv-muted,#656d76)}
.rv-rfam-spinner.rv--active{display:block}
.rv-upload-hdr{display:flex;justify-content:space-between;align-items:center;margin-bottom:16px}
.rv-upload-hdr h3{margin:0;font-size:16px;font-weight:600;color:var(--rv-text,#1f2328)}
.rv-upload-x{background:none;border:none;color:var(--rv-muted,#656d76);cursor:pointer;font-size:22px;line-height:1;padding:0 4px}
.rv-upload-x:hover{color:var(--rv-text,#1f2328)}
.rv-upload-section{margin-bottom:12px}
.rv-upload-lbl{font-size:13px;font-weight:600;color:var(--rv-text,#1f2328);margin-bottom:5px;display:flex;align-items:center;gap:8px}
.rv-upload-lbl span{font-weight:normal;color:var(--rv-muted,#656d76);font-family:monospace;font-size:12px}
.rv-upload-drop{border:1.5px dashed var(--rv-border,#d0d7de);border-radius:8px;padding:10px 14px;cursor:pointer;transition:border-color .15s,background .15s;position:relative;display:flex;align-items:center;gap:10px;font-size:13px;color:var(--rv-muted,#656d76)}
.rv-upload-drop:hover,.rv-upload-drop.rv--drag{border-color:var(--rv-accent,#0969da);background:color-mix(in srgb,var(--rv-accent,#0969da) 6%,transparent);color:var(--rv-text,#1f2328)}
.rv-upload-drop input[type=file]{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%}
.rv-upload-status{min-height:14px;font-size:13px;font-family:monospace;margin:8px 0 2px;color:var(--rv-muted,#656d76);line-height:1.5}
.rv-upload-status.rv--err{color:var(--rv-error,#cf222e)}
.rv-upload-status.rv--ok{color:var(--rv-accent2,#1a7f37)}
.rv-upload-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:14px}
.rv-upload-btn{padding:5px 16px;border-radius:6px;border:1px solid;font-size:14px;cursor:pointer;font-family:inherit;transition:background .15s}
.rv-upload-btn-cancel{background:transparent;border-color:var(--rv-border,#d0d7de);color:var(--rv-muted,#656d76)}
.rv-upload-btn-cancel:hover{border-color:var(--rv-text,#1f2328);color:var(--rv-text,#1f2328)}
.rv-upload-btn-load{background:var(--rv-accent,#0969da);border-color:var(--rv-accent,#0969da);color:#fff}
.rv-upload-btn-load:hover{filter:brightness(1.1)}
.rv-upload-btn-load:disabled{opacity:.45;cursor:not-allowed;filter:none}
/* About / Settings shared panel base */
.rv-about-panel,.rv-settings-panel{display:none;position:absolute;top:50%;left:50%;transform:translate(-50%,-50%);background:var(--rv-surface,#f6f8fa);border:1px solid var(--rv-border,#d0d7de);border-radius:12px;padding:20px;z-index:200;max-width:80%;box-shadow:0 8px 32px rgba(0,0,0,.15);font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;color:var(--rv-text,#1f2328)}
.rv-about-panel.rv-visible,.rv-settings-panel.rv-visible{display:block}
/* About panel */
.rv-about-panel{min-width:280px;max-width:380px;text-align:center}
.rv-about-logo{font-size:29px;margin:8px 0 4px}
.rv-about-logo img{filter:var(--rv-logo-filter,none)}
.rv-about-name{font-size:19px;font-weight:700;margin:0 0 2px}
.rv-about-ver{font-size:13px;color:var(--rv-muted,#656d76);font-family:monospace;margin:0 0 10px}
.rv-about-desc{font-size:14px;color:var(--rv-muted,#656d76);margin:0 0 14px;line-height:1.5}
.rv-about-links{display:flex;justify-content:center;gap:12px}
.rv-about-link{font-size:13px;color:var(--rv-accent,#0969da);text-decoration:none;display:flex;align-items:center;gap:4px}
.rv-about-link:hover{text-decoration:none;opacity:.8}
.rv-about-link:visited{color:var(--rv-accent,#0969da)}
/* Settings panel */
.rv-settings-panel{min-width:320px;max-width:min(400px,80%)}
.rv-settings-tabs{display:flex;gap:0;border-bottom:1px solid var(--rv-border,#d0d7de);margin:10px 0 0}
.rv-settings-tab{flex:1;padding:7px 6px;border:none;border-bottom:2px solid transparent;background:none;cursor:pointer;font-size:13px;color:var(--rv-muted,#656d76);font-family:inherit;transition:color .15s,border-color .15s}
.rv-settings-tab:hover{color:var(--rv-text,#1f2328)}
.rv-settings-tab.rv--active{color:var(--rv-accent,#0969da);border-bottom-color:var(--rv-accent,#0969da);font-weight:600}
.rv-settings-body{margin-top:10px;scrollbar-width:thin;overflow-y:auto;max-height:calc(80vh - 120px)}
.rv-settings-pane{display:none}
.rv-settings-pane.rv--active{display:block}
.rv-drag-handle{cursor:grab;user-select:none}
.rv-drag-handle:active{cursor:grabbing}
.rv-drag-handle>:not(button){pointer-events:none;user-select:none;-webkit-user-select:none;cursor:grab}
.rv-setting-row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:8px;font-size:14px}
.rv-setting-label{flex:1;white-space:nowrap}
.rv-setting-val{font-family:monospace;font-size:13px;color:var(--rv-muted,#656d76);min-width:24px;text-align:right}
.rv-setting-row input[type=color]{width:44px;height:24px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;cursor:pointer;padding:1px 2px;background:none}
.rv-setting-row input[type=range]{width:120px;cursor:pointer;accent-color:var(--rv-accent,#0969da)}
.rv-cm-type{display:flex;gap:6px;margin-bottom:10px}
.rv-cm-type-btn{flex:1;padding:4px;border:1px solid var(--rv-border,#d0d7de);border-radius:5px;background:transparent;font-size:13px;cursor:pointer;color:var(--rv-text,#1f2328);transition:all .15s}
.rv-cm-type-btn.rv--active{background:var(--rv-accent,#0969da);border-color:var(--rv-accent,#0969da);color:#fff}
.rv-stop-row{display:flex;align-items:center;gap:6px;margin-bottom:5px}
.rv-stop-val{width:52px;padding:3px 5px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;font-size:13px;font-family:monospace;background:var(--rv-bg,#fff);color:var(--rv-text,#1f2328)}
.rv-stop-del{border:none;background:none;cursor:pointer;color:var(--rv-muted,#656d76);font-size:16px;padding:0 3px;line-height:1}
.rv-stop-del:hover{color:var(--rv-error,#cf222e)}
.rv-stop-add{font-size:13px;color:var(--rv-accent,#0969da);background:none;border:1px dashed var(--rv-border,#d0d7de);border-radius:5px;padding:3px 10px;cursor:pointer;width:100%;margin-top:4px}
.rv-stop-add:hover{border-color:var(--rv-accent,#0969da)}
.rv-struct-order{margin-top:10px;display:none}
.rv-struct-order-list{display:flex;flex-direction:column;gap:3px;margin-top:5px;max-height:150px;overflow-y:auto}
.rv-struct-order-row{display:flex;align-items:center;gap:7px;padding:4px 8px;border:1px solid var(--rv-border,#d0d7de);border-radius:5px;font-size:13px;font-family:monospace;background:var(--rv-bg,#fff)}
.rv-struct-order-idx{color:var(--rv-muted,#656d76);min-width:14px;text-align:right;flex-shrink:0}
.rv-struct-order-lbl{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--rv-text,#1f2328)}
.rv-struct-order-src{color:var(--rv-muted,#656d76);font-size:12px;flex-shrink:0}
.rv-struct-order-btns{display:flex;flex-direction:column;gap:1px;flex-shrink:0}
.rv-struct-order-btn{border:none;background:none;cursor:pointer;color:var(--rv-muted,#656d76);padding:0 3px;line-height:1.2;font-size:11px}
.rv-struct-order-btn:hover{color:var(--rv-text,#1f2328)}
.rv-xml-target{margin-bottom:10px}
.rv-xml-target-list{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.rv-xml-target-row{display:flex;align-items:center;gap:8px;padding:4px 8px;border:1px solid var(--rv-border,#d0d7de);border-radius:5px;font-size:13px;font-family:monospace;background:var(--rv-bg,#fff);cursor:pointer;user-select:none}
.rv-xml-target-row input[type=checkbox]{accent-color:var(--rv-accent,#0969da);width:13px;height:13px;cursor:pointer;flex-shrink:0}
.rv-xml-target-row:hover{border-color:var(--rv-accent,#0969da)}
.rv-xml-target-idx{color:var(--rv-muted,#656d76);min-width:14px;text-align:right;flex-shrink:0}
.rv-xml-target-lbl{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--rv-text,#1f2328)}
.rv-annot-target{margin-bottom:10px}
.rv-annot-target-list{display:flex;flex-direction:column;gap:4px;margin-top:6px}
.rv-annot-target-row{display:flex;align-items:center;gap:8px;padding:4px 8px;border:1px solid var(--rv-border,#d0d7de);border-radius:5px;font-size:13px;font-family:monospace;background:var(--rv-bg,#fff);cursor:pointer;user-select:none}
.rv-annot-target-row input[type=radio]{accent-color:var(--rv-accent,#0969da);width:13px;height:13px;cursor:pointer;flex-shrink:0}
.rv-annot-target-row:hover{border-color:var(--rv-accent,#0969da)}
.rv-annot-target-lbl{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;color:var(--rv-text,#1f2328)}
.rv-struct-order-btn:disabled{opacity:.25;cursor:default}
/* Alignment view */
.rv-aln-view{display:none;position:absolute;inset:0;flex-direction:column;overflow:hidden;box-sizing:border-box;font-family:monospace;font-size:13px}
.rv-aln-view.rv--active{display:flex}
.rv-aln-scroll{flex:1;overflow:auto;min-height:0;background:var(--rv-bg,#fff);overflow-anchor:none}
.rv-aln-table{border-collapse:collapse;white-space:nowrap;table-layout:fixed}
.rv-aln-table th,.rv-aln-table td{padding:1px 0;line-height:1.45;overflow:hidden}
.rv-aln-thead th{position:sticky;top:0;z-index:3;background:var(--rv-surface,#f6f8fa);border-bottom:1px solid var(--rv-border,#d0d7de);font-weight:normal}
.rv-aln-tfoot td{position:sticky;bottom:0;z-index:3;background:var(--rv-surface,#f6f8fa);border-top:1px solid var(--rv-border,#d0d7de);font-weight:bold}
.rv--aln-mode .rv-canvas{display:flex;flex-direction:column}
.rv--aln-mode .rv-aln-view{flex:1;min-height:0;height:auto}
.rv-aln-name{position:sticky;left:0;z-index:2;background:var(--rv-bg,#fff);padding-right:8px;width:14ch;min-width:14ch;max-width:14ch;text-overflow:ellipsis;white-space:nowrap;color:var(--rv-muted,#656d76);font-size:12px;box-sizing:content-box}
.rv-aln-thead .rv-aln-name,.rv-aln-tfoot .rv-aln-name{z-index:4;background:var(--rv-surface,#f6f8fa);color:var(--rv-text,#1f2328);font-weight:bold}
.rv-aln-c{width:1ch;min-width:1ch;max-width:1ch;text-align:center}
`;
	// File parsers
	// Parse one or more dot-bracket structure records from a .db file.
	// Format per record:
	// >NAME
	// SEQUENCE
	// DOT-BRACKET [optional free-energy e.g. (-88.93)]
	//
	// Returns [{label, sequence, structure}, ...]
	//
	// or
	//
	// Parse a CT (connectivity table) file.
	// Header line: <nBases> [ENERGY = <e>] [label]
	// Data lines: n Base n-1 n+1 pairedWith naturalIndex
	// Multiple structures allowed (one header block each)
	// Pseudoknots are detected and encoded with [], {}, <> brackets
	function parseCTFile(text) {
		const records = [];
		const rawLines = text.replace(/\r/g, '').split('\n');
		// Split into blocks, each block starts with a header line
		// Header: optional whitespace, then digits, then whitespace/end
		const blocks = [];
		let cur = null;
		for (const raw of rawLines) {
			const line = raw.trim();
			if (!line) continue;
			if (/^\d+\s/.test(line) || /^\d+$/.test(line)) {
				// Could be header or data, we disambiguate by checking if 2nd field is a single letter
				const parts = line.split(/\s+/);
				const isData = parts.length >= 5 && /^[A-Za-z]$/.test(parts[1]) &&
					[0, 2, 3, 4, ...(parts.length > 5 ? [5] : [])].every(k => /^-?\d+$/.test(parts[k]));
				if (!isData) {
					// New block header
					cur = {
						header: line,
						lines: []
					};
					blocks.push(cur);
					continue;
				}
			}
			if (cur) cur.lines.push(line);
		}
		if (!blocks.length) throw new Error('No CT records found');
		for (const {
				header,
				lines
			}
			of blocks) {
			const hParts = header.trim().split(/\s+/);
			const n = parseInt(hParts[0]);
			if (isNaN(n) || n <= 0) throw new Error(`Invalid CT header: "${header.slice(0, 40)}"`);
			// Optional label to skip, ENERGY = value tokens, take remainder
			let label = header.replace(/^\s*\d+\s*/, '').replace(/ENERGY\s*=\s*[-\d.]+\s*/i, '').trim() || `structure_${records.length + 1}`;
			// Parse data lines
			const seq = new Array(n + 1).fill('');
			const paired = new Array(n + 1).fill(0); // 1-based
			for (const line of lines) {
				const p = line.split(/\s+/);
				if (p.length < 5) continue;
				const idx = parseInt(p[0]);
				if (isNaN(idx) || idx < 1 || idx > n) continue;
				seq[idx] = p[1].toUpperCase().replace('T', 'U');
				paired[idx] = parseInt(p[4]) || 0;
			}
			const sequence = seq.slice(1).join('');
			if (sequence.length !== n) throw new Error(`"${label}": expected ${n} bases, got ${sequence.length}`);
			// Convert pairs to dot-bracket with pseudoknot detection
			const structure = ctPairsToDotBracket(paired, n);
			records.push({
				label,
				sequence,
				structure
			});
		}
		if (!records.length) throw new Error('No valid CT records found');
		return records;
	}
	// Convert a 1-based pairs array to dot-bracket string, using [], {}, <> for pseudoknots
	function ctPairsToDotBracket(paired, n) {
		const BRACKETS = [
			['(', ')'],
			['[', ']'],
			['{', '}'],
			['<', '>'], ...Array.from({
				length: 26
			}, (_, i) => [
				String.fromCharCode(65 + i),
				String.fromCharCode(97 + i)
			]),
		];
		const db = new Array(n + 1).fill('.');
		// Collect canonical pairs (i < j)
		const pairs = [];
		for (let i = 1; i <= n; i++) {
			if (paired[i] > i) pairs.push([i, paired[i]]);
		}
		// Assign each pair a bracket level (0 = no crossing with same level)
		const levels = new Array(pairs.length).fill(0);
		for (let idx = 0; idx < pairs.length; idx++) {
			const [a, b] = pairs[idx];
			for (let lvl = 0; lvl < BRACKETS.length; lvl++) {
				let ok = true;
				for (let prev = 0; prev < idx; prev++) {
					if (levels[prev] !== lvl) continue;
					const [c, d] = pairs[prev];
					// Interleaving = pseudoknot: c < a < d < b or a < c < b < d
					if ((c < a && a < d && d < b) || (a < c && c < b && b < d)) {
						ok = false;
						break;
					}
				}
				if (ok) {
					levels[idx] = lvl;
					break;
				}
				if (lvl === BRACKETS.length - 1) levels[idx] = lvl;
			}
		}
		for (let idx = 0; idx < pairs.length; idx++) {
			const [a, b] = pairs[idx], bk = BRACKETS[levels[idx]];
			db[a] = bk[0];
			db[b] = bk[1];
		}
		return db.slice(1).join('');
	}
	// Parses a Stockholm 1.0 multiple sequence alignment file.
	// Requires #=GC SS_cons line for the consensus structure.
	// Shared Stockholm parser constants
	const _STO_BRACKET_RE = /[()[\]{}<>A-Za-z]/;
	// R2R strengthColorMap: 1 = red (>= 97%), 2 = black (>= 90%), 3 = grey (>= 75%), 4 = white (>= 50% present)
	const _STO_RED = '#cc0000', _STO_BLACK = '#111111', _STO_GREY = '#888888', _STO_WHITE = '#ffffff';

	// R2R-like structure rendering
	const _R2R_NUC_THRESH = [0.97, 0.9, 0.75];          // nucThreshold
	const _R2R_PRESENT_THRESH = [0.97, 0.9, 0.75, 0.5]; // nucPresentThreshold
	// Up to this many sequences R2R's GSC weights are used (as R2R/R-scape do).
	// GSC is too slow in a browser beyond that, so larger alignments use squid's position-based (PB)
	// weights, over every sequence.
	const _R2R_GSC_MAX_SEQS = 1000;
	// R2R column codes (reduced alignment): 0..3 = A, C, G, U, 4 = gap, 5 = degenerate letter (N)
	const _R2R_GAP = 4, _R2R_DEGEN = 5;

	const _STO_CLS_GAP = 5;
	const _STO_CLS = (() => {
		const t = new Uint8Array(256).fill(6);
		for (let c = 65; c <= 90; c++) t[c] = t[c + 32] = 4;
		for (const [ch, k] of [['A', 0], ['C', 1], ['G', 2], ['U', 3], ['T', 3]]) t[ch.charCodeAt(0)] = t[ch.toLowerCase().charCodeAt(0)] = k;
		t[45] = t[46] = t[95] = _STO_CLS_GAP;
		return t;
	})();
	function _stoClassInto(out, from, str) {
		for (let p = 0; p < str.length; p++) { const c = str.charCodeAt(p); out[from + p] = c < 256 ? _STO_CLS[c] : 6; }
		return from + str.length;
	}
	function _stoClassify(str, alnLen) {
		const out = new Uint8Array(alnLen).fill(_STO_CLS_GAP);
		_stoClassInto(out, 0, str.length > alnLen ? str.slice(0, alnLen) : str);
		return out;
	}

	// GSC weights 
	//   distance = 1 minus PairwiseIdentity (idents / min(#nongap1, #nongap2), case-sensitive raw chars)
	//   tree      = Cluster(..., CLUSTER_MIN)  (single linkage, squid's row/col swapping & tie order)
	//   weights   = upweight/downweight 
	// Returns Float64Array of N weights (sum N).
	function _computeGSCWeights(codes, alnLen) {
		const N = codes.length;
		const wgt = new Float64Array(N);
		if (N === 0) return wgt;
		if (N === 1) { wgt[0] = 1; return wgt; }
		const f = Math.fround;
		// Gaps are stored as 0 so the identity loop is a single compare
		const S = new Array(N), nongap = new Int32Array(N);
		for (let s = 0; s < N; s++) {
			const c = codes[s], a = new Uint8Array(alnLen);
			let n = 0;
			for (let p = 0; p < alnLen; p++) if (c[p] !== _R2R_GAP) { a[p] = c[p] + 1; n++; }
			S[s] = a; nongap[s] = n;
		}
		// MakeDiffMx
		const mx = [];
		for (let i = 0; i < N; i++) mx.push(new Float32Array(N));
		for (let i = 0; i < N; i++) {
			const si = S[i];
			for (let j = i; j < N; j++) {
				const sj = S[j];
				let id = 0;
				for (let p = 0; p < alnLen; p++) { const c = si[p]; if (c !== 0 && c === sj[p]) id++; }
				const len = nongap[i] < nongap[j] ? nongap[i] : nongap[j];
				const ident = len === 0 ? 0 : f(id / len);
				mx[i][j] = mx[j][i] = f(1.0 - ident);
			}
		}
		// Cluster(dmx, N, CLUSTER_MIN)
		const tLeft = new Int32Array(N - 1), tRight = new Int32Array(N - 1), tInc = new Int32Array(N - 1);
		const tLbl = new Float32Array(N - 1), tRbl = new Float32Array(N - 1), diff = new Float32Array(N - 1);
		const coord = new Int32Array(N);
		for (let c = 0; c < N; c++) coord[c] = c;
		for (let Np = N; Np >= 2; Np--) {
			let min = f(999999.), i = 0, j = 0;
			for (let row = 0; row < Np; row++) {
				const r = mx[row];
				for (let col = row + 1; col < Np; col++) if (r[col] < min) { min = r[col]; i = row; j = col; }
			}
			const k = Np - 2;
			tLeft[k] = coord[i]; tRight[k] = coord[j];
			diff[k] = min;
			tLbl[k] = min; tRbl[k] = min;
			if (coord[i] >= N) tLbl[k] = f(tLbl[k] - diff[coord[i] - N]);
			if (coord[j] >= N) tRbl[k] = f(tRbl[k] - diff[coord[j] - N]);
			tInc[k] = (coord[i] < N ? 1 : tInc[coord[i] - N]) + (coord[j] < N ? 1 : tInc[coord[j] - N]);
			if (i === Np - 1 || j === Np - 2) { const t = i; i = j; j = t; }
			if (i !== Np - 2) {
				let tr = mx[Np - 2]; mx[Np - 2] = mx[i]; mx[i] = tr;
				for (let row = 0; row < Np; row++) { const tc = mx[row][Np - 2]; mx[row][Np - 2] = mx[row][i]; mx[row][i] = tc; }
				const tcd = coord[i]; coord[i] = coord[Np - 2]; coord[Np - 2] = tcd;
			}
			if (j !== Np - 1) {
				let tr = mx[Np - 1]; mx[Np - 1] = mx[j]; mx[j] = tr;
				for (let row = 0; row < Np; row++) { const tc = mx[row][Np - 1]; mx[row][Np - 1] = mx[row][j]; mx[row][j] = tc; }
				const tcd = coord[j]; coord[j] = coord[Np - 1]; coord[Np - 1] = tcd;
			}
			i = Np - 2; j = Np - 1;
			const ri = mx[i], rj = mx[j];
			for (let col = 0; col < Np; col++) ri[col] = Math.min(ri[col], rj[col]);
			for (let col = 0; col < Np; col++) mx[col][i] = ri[col];
			coord[Np - 2] = Np + N - 2;
		}
		// Upweight (children have larger tree index than parents, iterate k = N-2 down to 0)
		const lwt = new Float32Array(2 * N - 1), rwt = new Float32Array(2 * N - 1), fwt = new Float32Array(2 * N - 1);
		for (let k = N - 2; k >= 0; k--) {
			const node = k + N, ld = tLeft[k], rd = tRight[k];
			lwt[node] = f(f(lwt[ld] + rwt[ld]) + tLbl[k]);
			rwt[node] = f(f(lwt[rd] + rwt[rd]) + tRbl[k]);
		}
		// Downweight from root (node N = tree[0]), parents before children, k = 0 up to N-2
		fwt[N] = N;
		for (let k = 0; k <= N - 2; k++) {
			const node = k + N, ld = tLeft[k], rd = tRight[k];
			const tot = f(lwt[node] + rwt[node]);
			if (tot > 0) {
				fwt[ld] = f(fwt[node] * f(lwt[node] / tot));
				fwt[rd] = f(fwt[node] * f(rwt[node] / tot));
			} else {
				const lnum = ld >= N ? tInc[ld - N] : 1, rnum = rd >= N ? tInc[rd - N] : 1;
				fwt[ld] = f(f(fwt[node] * lnum) / (lnum + rnum));
				fwt[rd] = f(f(fwt[node] * rnum) / (lnum + rnum));
			}
		}
		for (let i = 0; i < N; i++) wgt[i] = fwt[i];
		return wgt;
	}

	// Position-based weights. Returns Float64Array of N weights (sum N).
	function _computePBWeights(codes, alnLen) {
		const N = codes.length;
		const wgt = new Float64Array(N);
		if (N === 0) return wgt;
		if (N === 1) { wgt[0] = 1; return wgt; }
		const f = Math.fround;
		const w = new Float32Array(N), cnt = new Int32Array(6);
		for (let p = 0; p < alnLen; p++) {
			cnt.fill(0);
			for (let i = 0; i < N; i++) cnt[codes[i][p]]++;
			let nres = 0;
			for (let x = 0; x < 6; x++) if (x !== _R2R_GAP && cnt[x] > 0) nres++;
			for (let i = 0; i < N; i++) { const x = codes[i][p]; if (x !== _R2R_GAP) w[i] = f(w[i] + 1 / f(nres * cnt[x])); }
		}
		for (let i = 0; i < N; i++) {
			let len = 0;
			const c = codes[i];
			for (let p = 0; p < alnLen; p++) if (c[p] !== _R2R_GAP) len++;
			w[i] = len > 0 ? f(w[i] / len) : 0;
		}
		let sum = 0;
		for (let i = 0; i < N; i++) sum = f(sum + w[i]);
		const norm = sum > 0 ? f(N / sum) : 0;
		for (let i = 0; i < N; i++) wgt[i] = sum > 0 ? f(w[i] * norm) : 1;
		return wgt;
	}

	// Per-column normalized frequencies, residues and gaps both count, degenerate letters are ignored, normalized to sum 1.
	// Returns Float64Array(alnLen*5) laid out [A,C,G,U,gap] per column.
	function _r2rColumnFreqs(codes, weights, alnLen) {
		const F = new Float64Array(alnLen * 5);
		for (let s = 0; s < codes.length; s++) {
			const w = weights ? weights[s] : 1, c = codes[s];
			for (let p = 0; p < alnLen; p++) { const x = c[p]; if (x !== _R2R_DEGEN) F[p * 5 + x] += w; }
		}
		for (let p = 0; p < alnLen; p++) {
			const o = p * 5, norm = F[o] + F[o + 1] + F[o + 2] + F[o + 3] + F[o + 4];
			if (norm > 0) for (let k = 0; k < 5; k++) F[o + k] /= norm;
			else F[o + 4] = NaN; // All-degenerate column
		}
		return F;
	}

	// R2R consensus symbol + strength for one column (exact rule order of GSCWeightedConsensus_OneColumn)
	function _r2rClassify(F, o) {
		const T = _R2R_NUC_THRESH;
		for (let t = 0; t < T.length; t++)
			for (let n = 0; n < 4; n++)
				if (F[o + n] >= T[t]) return { sym: 'ACGU'[n], strength: t + 1 };
		for (let t = 0; t < T.length; t++) {
			if (F[o] + F[o + 2] >= T[t]) return { sym: 'R', strength: t + 1 };
			if (F[o + 1] + F[o + 3] >= T[t]) return { sym: 'Y', strength: t + 1 };
		}
		const P = _R2R_PRESENT_THRESH;
		for (let t = 0; t < P.length; t++)
			if (1.0 - F[o + 4] >= P[t]) return { sym: 'n', strength: t + 1 };
		return { sym: '-', strength: 0 };
	}

	// Build per-column display descriptors.
	// R2R colours (strengthColorMap): 1 red, 2 black, 3 grey, 4 white. Letters use the same map.
	// '-' columns are removed (RemoveGaps) unless paired
	function _r2rDisplayColumns(F, alnLen, pairedMask) {
		const TXT = [null, _STO_RED, _STO_BLACK, _STO_GREY];
		const FILL = [null, _STO_RED, _STO_BLACK, _STO_GREY, _STO_WHITE];
		const allBD = new Array(alnLen), allSeq = new Array(alnLen);
		for (let p = 0; p < alnLen; p++) {
			const o = p * 5;
			const pct = v => Number.isFinite(v) ? +(v * 100).toFixed(1) : 0;
			const colStats = { A: pct(F[o]), C: pct(F[o + 1]), G: pct(F[o + 2]), U: pct(F[o + 3]),
				gap: Number.isFinite(F[o + 4]) ? pct(F[o + 4]) : 100 };
			// Most common nucleotide (used only as the layout's sequence letter)
			let mx = 'N', mv = 0;
			for (let n = 0; n < 4; n++) if (F[o + n] > mv) { mv = F[o + n]; mx = 'ACGU'[n]; }
			allSeq[p] = mx;
			const { sym, strength } = _r2rClassify(F, o);
			if (sym === 'n') allBD[p] = { letter: null, textColor: null, fillColor: FILL[strength], colStats };
			else if (sym === '-') allBD[p] = pairedMask[p] ? { letter: null, textColor: null, fillColor: null, colStats } : { skip: true, colStats };
			else allBD[p] = { letter: sym, textColor: TXT[strength], fillColor: null, colStats };
		}
		return { allBD, allSeq };
	}

	// % canonical pairs (AU/UA/GC/CG/GU/UG) per paired column, over sequences that have a
	// nucleotide at both ends, each sequence counts with its weight (uniform when weights=null).
	function _r2rCanonPct(codes, weights, alnLen, pairedCols) {
		const out = new Array(alnLen).fill(null);
		// Codes: 0 A, 1 C, 2 G, 3 U. Canonical: A-U, C-G, G-U (both orders)
		const CAN = [[0,0,0,1],[0,0,1,0],[0,1,0,1],[1,0,1,0]];
		for (const [ci, cj] of pairedCols) {
			let can = 0, tot = 0;
			for (let s = 0; s < codes.length; s++) {
				const a = codes[s][ci], b = codes[s][cj];
				if (a > 3 || b > 3) continue;
				const w = weights ? weights[s] : 1;
				tot += w;
				if (CAN[a][b]) can += w;
			}
			const pct = tot > 0 ? (can / tot) * 100 : 0;
			out[ci] = pct; out[cj] = pct;
		}
		return out;
	}

	// Shared Stockholm consensus builder (used by both the in-memory and the chunked parser).
	// Reproduces what R-scape draws with R2R (default options):
	//   1. R-scape original_msa_manipulate():
	//        RemoveFragments(-F 0) : drop sequences with no residues
	//        RemoveGapColumns(0.75): keep a column only if residues/(residues+gaps) >= 0.25
	//                                (unweighted, '~' missing ignored, any letter is a residue)
	//        RemoveBrokenBasepairs : a pair (SS_cons or SS_cons_*) losing a column is unpaired
	//        ConvertDegen2N / ConvertMissingNonresidue2Gap, T>U, uppercase
	//   2. GSC weights are computed on the kept columns only
	//   3. R2R drawing with "keep allpairs": '-' columns are dropped unless paired.
	//   seqs         : every sequence of the alignment (order kept), each a gapped string or a
	//                  Uint8Array of class codes (_stoClassify)
	//   ssCons       : raw #=GC SS_cons string
	//   featureLines : raw #=GC SS_cons_* strings (their pairs are kept like SS_cons pairs)
	// Returns the kept-column arrays (positionLabels = original alignment columns), trimmed/untrimmed
	// (ssEnds) data and two display variants: wVar (default, weighted when >= 2 sequences) and rVar
	// (unweighted, for the W toggle, null when no weighting applies). Both share the same columns.
	const _RSCAPE_MIN_RES_FRAC = 0.25; // One minus the R-scape --gapthresh of 0.75
	// Plot gaps (RFviewJS.plotGaps, or the plotGaps config key): every alignment column is drawn.
	// The columns normally left out (step 1, mostly gaps, and step 3, R2R '-' columns) appear as
	// white circles with a grey outline. Statistics, weights and pairs are unchanged: a pair
	// that lost a column in step 1 stays unpaired. Read when an alignment is parsed, and shared
	// by every viewer on the page.
	let _stoPlotGaps = false;
	const _STO_GAP_STROKE = '#aaaaaa';
	const _stoGapCell = colStats => ({ letter: null, textColor: null, fillColor: _STO_WHITE, strokeColor: _STO_GAP_STROKE, gap: true, colStats });
	function _stoBuildConsensus(seqs, ssCons, featureLines = null) {
		const alnLen = ssCons.length;
		// 1. R-scape preprocessing (class codes: <= 4 letter, 5 counted gap, 6 other)
		const seqsUsed = [];
		for (const sq of seqs) {
			const a = typeof sq === 'string' ? _stoClassify(sq, alnLen) : sq;
			for (let p = 0; p < alnLen; p++) if (a[p] <= 4) { seqsUsed.push(a); break; }
		}
		const useCol = new Uint8Array(alnLen);
		{
			const res = new Int32Array(alnLen), tot = new Int32Array(alnLen);
			for (const a of seqsUsed)
				for (let p = 0; p < alnLen; p++) {
					const x = a[p];
					if (x <= 4) { res[p]++; tot[p]++; }
					else if (x === _STO_CLS_GAP) tot[p]++;
				}
			for (let p = 0; p < alnLen; p++) useCol[p] = res[p] > 0 && res[p] / tot[p] >= _RSCAPE_MIN_RES_FRAC ? 1 : 0;
		}
		// Plot gaps: unweighted composition of the columns removed above, for their tooltips
		const removedStats = new Map();
		if (_stoPlotGaps) {
			for (let p = 0; p < alnLen; p++) {
				if (useCol[p]) continue;
				const cnt = [0, 0, 0, 0];
				let tot = 0;
				for (const a of seqsUsed) {
					const x = a[p];
					if (x < 4) cnt[x]++;
					if (x <= 4 || x === _STO_CLS_GAP) tot++;
				}
				const pct = v => tot ? +(v / tot * 100).toFixed(1) : 0;
				const res = cnt[0] + cnt[1] + cnt[2] + cnt[3];
				removedStats.set(p, { A: pct(cnt[0]), C: pct(cnt[1]), G: pct(cnt[2]), U: pct(cnt[3]), gap: tot ? pct(tot - res) : 100 });
			}
		}
		const sArr = Array.from(ssCons).map(c => _STO_BRACKET_RE.test(c) ? c : '.');
		{
			const { pairs: p0, pseudoPairs: k0 } = parseDotBracket(sArr.join(''));
			for (let i = 0; i < alnLen; i++) { const j = p0[i]; if (j > i && !(useCol[i] && useCol[j])) sArr[i] = sArr[j] = '.'; }
			for (const { i, j } of k0) if (!(useCol[i] && useCol[j])) sArr[i] = sArr[j] = '.';
		}
		const structFull = sArr.join('');
		const featKeep = new Uint8Array(alnLen);
		for (const str of featureLines || []) {
			if (!str || str.length !== alnLen) continue;
			for (const { i, j } of matchBracketPairs(str)) if (useCol[i] && useCol[j]) featKeep[i] = featKeep[j] = 1;
		}
		const cols = [];
		for (let p = 0; p < alnLen; p++) if (useCol[p]) cols.push(p);
		const L = cols.length;
		// Reduced alignment in R2R codes: degenerate letters become N, T becomes U, any non-letter becomes a gap
		const codes = seqsUsed.map(a => {
			const o = new Uint8Array(L);
			for (let k = 0; k < L; k++) { const x = a[cols[k]]; o[k] = x < 4 ? x : x === 4 ? _R2R_DEGEN : _R2R_GAP; }
			return o;
		});
		// R2R weighted consensus on the reduced alignment: GSC up to _R2R_GSC_MAX_SEQS, PB above
		const N = codes.length;
		let weights = null, weighting = null;
		if (N >= 2) {
			if (N <= _R2R_GSC_MAX_SEQS) { weights = _computeGSCWeights(codes, L); weighting = 'GSC'; }
			else { weights = _computePBWeights(codes, L); weighting = 'PB'; }
		}
		const pairedSub = cols.map(p => structFull[p] !== '.' || featKeep[p] === 1);
		const { pairs: pairsFull, pseudoPairs: pseudoFull } = parseDotBracket(structFull);
		const subIdx = new Int32Array(alnLen).fill(-1);
		cols.forEach((p, k) => { subIdx[p] = k; });
		const pairedColsSub = [];
		for (let i = 0; i < alnLen; i++) if (pairsFull[i] > i) pairedColsSub.push([subIdx[i], subIdx[pairsFull[i]]]);
		for (const { i, j } of pseudoFull) if (i < j) pairedColsSub.push([subIdx[i], subIdx[j]]);
		const mk = W => {
			const F = _r2rColumnFreqs(codes, W, L);
			const sub = _r2rDisplayColumns(F, L, pairedSub);
			const canonSub = _r2rCanonPct(codes, W, L, pairedColsSub);
			const allBD = new Array(alnLen), allSeq = new Array(alnLen), canon = new Array(alnLen).fill(null);
			for (let p = 0; p < alnLen; p++) {
				const k = subIdx[p];
				if (k < 0) { allBD[p] = _stoPlotGaps ? _stoGapCell(removedStats.get(p)) : { skip: true, colStats: null }; allSeq[p] = 'N'; }
				else {
					const bd = sub.allBD[k];
					// Plot gaps: R2R '-' columns (dropped, or blank when paired) become gap circles too
					allBD[p] = _stoPlotGaps && (bd.skip || (bd.letter == null && !bd.fillColor)) ? _stoGapCell(bd.colStats) : bd;
					allSeq[p] = sub.allSeq[k]; canon[p] = canonSub[k];
				}
			}
			return { allBD, allSeq, canon };
		};
		const vW = mk(weights);
		const vR = weights ? mk(null) : null;
		// 3. columns drawn: R2R drops '-' columns except paired ones ("keep allpairs"), so a
		// pair never loses one partner here.
		let keep = [];
		for (let c = 0; c < alnLen; c++) if (!vW.allBD[c].skip) keep.push(c);
		if (!keep.length) keep = Array.from({ length: alnLen }, (_, c) => c); // Render something valid
		const cell = bd => bd.skip ? { letter: null, textColor: null, fillColor: null, colStats: bd.colStats } : bd;
		const pick = v => ({ seq: keep.map(c => v.allSeq[c]), bd: keep.map(c => cell(v.allBD[c])), canon: keep.map(c => v.canon[c]) });
		const pW = pick(vW), pR = vR ? pick(vR) : null;
		const struct = keep.map(c => structFull[c]);
		const posLabels = keep.map(c => c + 1);
		// Trim terminal positions unpaired in SS_cons. Untrimmed arrays go into ssEnds for the toggle.
		// (SS_cons_* features in the trimmed ends are kept for the full view by _stoMakeRecord.)
		let trimS = 0, trimE = struct.length - 1;
		while (trimS <= trimE && struct[trimS] === '.') trimS++;
		while (trimE >= trimS && struct[trimE] === '.') trimE--;
		if (trimS > trimE) trimS = 0; // Fully single-stranded, don't trim at all
		const trimmed = trimS > 0 || trimE < struct.length - 1;
		const cut = a => trimmed ? a.slice(trimS, trimE + 1) : a.slice();
		let ssEnds = null;
		if (trimmed) {
			ssEnds = {
				trimS, trimE,
				fullSeq: pW.seq.slice(), fullStruct: struct.slice(), fullBaseDisplay: pW.bd.slice(),
				fullPositionLabels: posLabels.slice(), fullCanonPct: pW.canon.slice(),
			};
			if (pR) {
				ssEnds._wVar = { fullSeq: ssEnds.fullSeq, fullBaseDisplay: ssEnds.fullBaseDisplay, fullCanonPct: ssEnds.fullCanonPct };
				ssEnds._rVar = { fullSeq: pR.seq.slice(), fullBaseDisplay: pR.bd.slice(), fullCanonPct: pR.canon.slice() };
			}
		}
		const variant = p => ({ sequence: cut(p.seq).join(''), baseDisplay: cut(p.bd), pairCanonPct: cut(p.canon) });
		return {
			alnLen, structFull, ssEnds, weighting,
			structure: cut(struct).join(''),
			positionLabels: cut(posLabels),
			wVar: variant(pW),
			rVar: pR ? variant(pR) : null,
		};
	}

	// Name taken from #=GF ID or #=GF AC, or falls back to filename hint.
	// Returns [{label, sequence, structure, baseDisplay}], one record per alignment block.
	//
	// Sequences kept as text per Stockholm alignment block, for the alignment view. The consensus
	// always uses every sequence (the rest are kept as 1-byte class codes only).
	const _STO_MAX_SEQS = 1000;

	// SS_cons_* feature lines give {ssConsFeatures: {name: [drawnIdx, ...]}, ssConsPkPairs: {name: [{i, j}, ...]}}.
	// A feature covers every drawn column whose character is not '.', ':', '_' or '-'. Its bracket /
	// letter pairs become inset pairs when both ends are drawn.
	function _stoFeatureAnnotations(featParts, alnLen, positionLabels) {
		const colToRi = colToRenderedMap(positionLabels);
		const ssConsFeatures = {}, ssConsPkPairs = {};
		for (const [fn, parts] of Object.entries(featParts)) {
			const str = parts.join('');
			if (str.length !== alnLen) continue;
			const pos = [];
			for (let c = 0; c < alnLen; c++) {
				if ('.:_-'.includes(str[c])) continue;
				const ri = colToRi.get(c);
				if (ri !== undefined) pos.push(ri);
			}
			const featPairs = [];
			for (const { i, j } of matchBracketPairs(str)) {
				const ri = colToRi.get(i), rj = colToRi.get(j);
				if (ri !== undefined && rj !== undefined) featPairs.push({ i: Math.min(ri, rj), j: Math.max(ri, rj) });
			}
			if (pos.length) ssConsFeatures[fn] = pos.sort((x, y) => x - y);
			if (featPairs.length) ssConsPkPairs[fn] = featPairs;
		}
		return { ssConsFeatures, ssConsPkPairs };
	}

	// One structure record from a finished Stockholm alignment block (null when it has no
	// SS_cons or no sequences). seqs maps id to text (alignment view), extra maps id to {a, n} class codes
	// of the sequences beyond those (consensus only).
	function _stoMakeRecord({ id, ac, seqs, extra, ssConsParts, featParts, filenameFallback }) {
		if (!ssConsParts.length || !(seqs.size + (extra?.size || 0))) return null;
		const ssCons = ssConsParts.join('');
		const alnLen = ssCons.length;
		let maxLen = 0;
		for (const sq of seqs.values()) if (sq.length > maxLen) maxLen = sq.length;
		if (extra) for (const e of extra.values()) if (e.n > maxLen) maxLen = e.n;
		if (maxLen !== alnLen) throw new Error('Stockholm: SS_cons length does not match alignment columns');
		const all = [...seqs.values()];
		if (extra)
			for (const e of extra.values()) {
				if (e.n === alnLen) { all.push(e.a.subarray(0, alnLen)); continue; }
				const a = new Uint8Array(alnLen).fill(_STO_CLS_GAP); // Short sequence: padded with gaps
				a.set(e.a.subarray(0, e.n));
				all.push(a);
			}
		// R2R consensus over every sequence (weighted by default, unweighted variant for the W toggle)
		const C = _stoBuildConsensus(all, ssCons, Object.values(featParts).map(p => p.join('')));
		const { ssConsFeatures, ssConsPkPairs } = _stoFeatureAnnotations(featParts, alnLen, C.positionLabels);
		if (C.ssEnds) {
			// Features mapped onto the untrimmed columns, for the SS-ends view: a feature (or a pair
			// feature with one end) lying in a trimmed end is still drawn when the ends are shown.
			const full = _stoFeatureAnnotations(featParts, alnLen, C.ssEnds.fullPositionLabels);
			C.ssEnds.fullSsConsFeatures = full.ssConsFeatures;
			C.ssEnds.fullSsConsPkPairs = full.ssConsPkPairs;
		}
		return {
			label: ac || id || (filenameFallback ? filenameFallback.replace(/\.[^.]+$/, '') : null) || 'alignment',
			sequence: C.wVar.sequence,
			structure: C.structure,
			baseDisplay: C.wVar.baseDisplay,
			positionLabels: C.positionLabels,
			pairCanonPct: C.wVar.pairCanonPct,
			alnSeqs: [...seqs.entries()].map(([name, seq]) => ({ name, seq })),
			alnStruct: Array.from(ssCons).map(c => _STO_BRACKET_RE.test(c) ? c : '.').join(''),
			alnLen,
			ssConsFeatures,
			ssConsPkPairs,
			ssEnds: C.ssEnds, // null if no terminal unpaired bases were trimmed
			// Sequence weighting (W toggle): weighted / unweighted display variants
			weighting: C.weighting,
			nSeqs: seqs.size + (extra?.size || 0), // Sequences in the block (alnSeqs holds at most _STO_MAX_SEQS)
			_wVar: C.rVar ? C.wVar : undefined,
			_rVar: C.rVar || undefined,
		};
	}

	// Line-by-line Stockholm reader shared by the text and the streamed (chunked) parser.
	// Interleaved blocks append to the same sequence. The first maxSeqs sequence ids of each
	// alignment block are kept as text (alignment view), every further sequence is kept only as
	// 1-byte class codes, so the consensus covers the whole alignment without holding all of it
	// as strings. Each '//' (or the end of input) closes a block, which gives one record.
	function _stoReader(filenameFallback, maxSeqs = _STO_MAX_SEQS) {
		const records = [];
		let id = null, ac = null;
		const seqs = new Map();  // seqId to gapped sequence (first maxSeqs)
		const extra = new Map(); // seqId to {a: Uint8Array class codes, n: length} (the rest)
		const ssConsParts = [], featParts = {};
		const appendExtra = (sid, seq) => {
			let e = extra.get(sid);
			if (!e) extra.set(sid, e = { a: new Uint8Array(Math.max(64, seq.length)), n: 0 });
			if (e.n + seq.length > e.a.length) { // Grow (doubling)
				const b = new Uint8Array(Math.max(e.a.length * 2, e.n + seq.length));
				b.set(e.a.subarray(0, e.n));
				e.a = b;
			}
			e.n = _stoClassInto(e.a, e.n, seq);
		};
		const endBlock = () => {
			const rec = _stoMakeRecord({ id, ac, seqs, extra, ssConsParts, featParts, filenameFallback });
			if (rec) records.push(rec);
			id = ac = null;
			seqs.clear();
			extra.clear();
			ssConsParts.length = 0;
			for (const k of Object.keys(featParts)) delete featParts[k];
		};
		const line = raw => {
			if (raw === '//') return endBlock();
			if (raw.startsWith('#')) {
				if (raw.startsWith('#=GF ID ')) id = raw.slice(8).trim();
				else if (raw.startsWith('#=GF AC ')) ac = raw.slice(8).trim();
				else if (raw.startsWith('#=GC')) {
					const f = raw.trim().split(/\s+/);
					if (f.length < 3) return;
					if (f[1] === 'SS_cons') ssConsParts.push(f[2]);
					else if (f[1].startsWith('SS_cons_') && f[1].length > 8) (featParts[f[1].slice(8)] || (featParts[f[1].slice(8)] = [])).push(f[2]);
				}
				return;
			}
			const f = raw.trim().split(/\s+/);
			if (f.length < 2) return;
			const sid = f[0], seq = f[f.length - 1];
			if (seqs.has(sid)) seqs.set(sid, seqs.get(sid) + seq);
			else if (seqs.size < maxSeqs && !extra.has(sid)) seqs.set(sid, seq);
			else appendExtra(sid, seq);
		};
		const finish = () => {
			endBlock(); // File may lack the final '//'
			if (!records.length) throw new Error('No valid Stockholm alignment found');
			return records;
		};
		return { line, finish };
	}

	function parseStockholmFile(text, filenameFallback) {
		const reader = _stoReader(filenameFallback);
		for (const raw of text.split(/\r\n|\r|\n/)) reader.line(raw);
		return reader.finish();
	}

	// Streaming Stockholm parser, reads the file in chunks via parseFileChunked and never
	// assembles the full text. The consensus always uses every sequence, useAllSeqs also keeps
	// every sequence as text for the alignment view (default: the first _STO_MAX_SEQS).
	async function parseStockholmFileChunked(file, filenameFallback, parseFileChunked, useAllSeqs, onProgress) {
		const reader = _stoReader(filenameFallback, useAllSeqs ? Infinity : _STO_MAX_SEQS);
		if (onProgress) onProgress('Reading file. Please wait...');
		await parseFileChunked(file, reader.line);
		return reader.finish();
	}


	// RDAT file (RMDB format, also as written by RNA Framework pipelines): one "KEY value" line
	// per field, separated by tabs or spaces. Used here: NAME, SEQUENCE, STRUCTURE (both
	// required, same length) and REACTIVITY (optional, also REACTIVITY:1, the first data row).
	// Reactivities are one value per base, or one per SEQPOS position (numbers, with or without
	// the base letter, shifted by OFFSET) when a SEQPOS line is given. NaN and missing values
	// become null. A new NAME (or RDAT_VERSION) line starts another record.
	// Returns [{label, sequence, structure, values?}], the same records as parseDbFile.
	const _RDAT_KEY_RE = /^(RDAT_VERSION|VERSION|NAME|SEQUENCE|STRUCTURE|OFFSET|SEQPOS|REACTIVITY(?::\d+)?|REACTIVITY_ERROR(?::\d+)?|ANNOTATION(?:_DATA)?(?::\d+)?|COMMENT|MUTPOS|XSEL(?:_REFINE)?(?::\d+)?|TRACE(?::\d+)?|READS(?::\d+)?)(?:[\t ]+(.*))?$/;
	function parseRdatFile(text) {
		const blocks = [];
		let cur = null;
		for (const raw of text.replace(/\r/g, '').split('\n')) {
			const m = raw.trim().match(_RDAT_KEY_RE);
			if (!m) continue;
			const key = m[1], val = (m[2] || '').trim();
			if (!cur || key === 'RDAT_VERSION' || key === 'VERSION' || (key === 'NAME' && (cur.NAME != null || cur.SEQUENCE != null))) blocks.push(cur = {});
			const k = /^REACTIVITY(:\d+)?$/.test(key) ? 'REACTIVITY' : key;
			if (cur[k] == null) cur[k] = val; // First occurrence wins (REACTIVITY:1 before :2)
		}
		const records = [];
		for (const b of blocks) {
			if (b.SEQUENCE == null && b.STRUCTURE == null && b.NAME == null) continue; // Version line only
			const label = b.NAME || `Structure ${records.length + 1}`;
			const seqRaw = (b.SEQUENCE || '').replace(/\s/g, ''), strRaw = (b.STRUCTURE || '').replace(/\s/g, '');
			if (!seqRaw) throw new Error(`"${label}": missing SEQUENCE line`);
			if (!/^[A-Za-z\-]+$/.test(seqRaw)) throw new Error(`"${label}": invalid characters in SEQUENCE`);
			if (!strRaw) throw new Error(`"${label}": missing STRUCTURE line`);
			if (strRaw.length !== seqRaw.length) throw new Error(`"${label}": structure length (${strRaw.length}) ≠ sequence length (${seqRaw.length})`);
			const balErr = checkBracketBalance(strRaw, false);
			if (balErr) throw new Error(`"${label}": ${balErr}`);
			const rec = { label, sequence: normalizeSeq(seqRaw), structure: strRaw };
			if (b.REACTIVITY) {
				const vals = b.REACTIVITY.split(/[\s,]+/).filter(Boolean).map(v => { const x = parseFloat(v); return Number.isFinite(x) ? x : null; });
				if (b.SEQPOS) {
					// One value per listed position: place them, everything else is missing
					const offset = parseInt(b.OFFSET, 10) || 0;
					const pos = b.SEQPOS.split(/[\s,]+/).filter(Boolean).map(t => parseInt(t.replace(/^[A-Za-z]/, ''), 10));
					if (pos.length !== vals.length) throw new Error(`"${label}": ${vals.length} reactivity values for ${pos.length} SEQPOS positions`);
					rec.values = new Array(seqRaw.length).fill(null);
					pos.forEach((q, k) => {
						const idx = q - offset - 1;
						if (!(idx >= 0 && idx < seqRaw.length)) throw new Error(`"${label}": SEQPOS position ${q} is outside the sequence`);
						rec.values[idx] = vals[k];
					});
				} else {
					if (vals.length !== seqRaw.length) throw new Error(`"${label}": reactivity length (${vals.length}) ≠ sequence length (${seqRaw.length})`);
					rec.values = vals;
				}
			}
			records.push(rec);
		}
		if (!records.length) throw new Error('No valid records found');
		return records;
	}
	// Dot-plot (.dp) file of base-pairing probabilities, as written by RNA Framework: an optional
	// first line with the sequence length, an optional header line, then one pair per line as
	// i <TAB> j <TAB> -log10(probability), with 1-based positions.
	// Returns [{i, j, prob}] with 0-based positions and prob between 0 and 1.
	function parseDpFile(text) {
		const pairs = [];
		for (const raw of text.replace(/\r/g, '').split('\n')) {
			const cols = raw.trim().split(/\s+/);
			if (cols.length < 3) continue; // Length line, blank line
			const i = Number(cols[0]), j = Number(cols[1]), v = Number(cols[2]);
			if (!Number.isInteger(i) || !Number.isInteger(j)) continue; // Header line
			if (i < 1 || j < 1 || i === j || !Number.isFinite(v) || v < 0) throw new Error(`invalid dot-plot line: "${raw.trim().slice(0, 40)}"`);
			pairs.push({ i: Math.min(i, j) - 1, j: Math.max(i, j) - 1, prob: Math.pow(10, -v) });
		}
		if (!pairs.length) throw new Error('no base-pair probabilities found');
		return pairs;
	}

	function parseDbFile(text, filenameFallback) {
		// Auto-detect Stockholm format
		const firstLine = text.replace(/\r/g, '').split('\n').find(l => l.trim());
		if (firstLine?.startsWith('# STOCKHOLM')) return parseStockholmFile(text, filenameFallback);
		// Auto-detect RDAT format: "KEY value" lines
		if (/^(RDAT_VERSION|VERSION|NAME|SEQUENCE|STRUCTURE|COMMENT)[\t ]/.test(firstLine?.trim() || '')) return parseRdatFile(text);
		// Auto-detect CT format: first non-empty line starts with digits
		const p = firstLine?.trim().split(/\s+/) || [];
		if (/^\d+$/.test(p[0]) && (p.length === 1 || !/^[ACGUTacgut]$/i.test(p[1]))) return parseCTFile(text);
		// Valid characters for each line type
		const SEQ_RE = /^[A-Za-z\-]+$/;
		const STRUCT_RE = /^[().\[\]{}<>A-Za-z-]+$/; // Dot-bracket + pseudoknot letters
		// Strip trailing free-energy annotation like " (-88.93)"
		const stripFE = s => s.replace(/\s+\(\s*[-−]?\d+\.?\d*\s*\)\s*$/, '').trim();
		const records = [];
		const rawLines = text.replace(/\r/g, '').split('\n');
		let i = 0;
		while (i < rawLines.length) {
			const line = rawLines[i].trim();
			if (!line) {
				i++;
				continue;
			} // Blank line, skip
			if (line.startsWith('>')) {
				// Named record: >label / sequence / structure
				const label = line.slice(1).trim() || `structure_${records.length + 1}`;
				const seqRaw = (rawLines[i + 1] || '').trim();
				const strRaw = stripFE((rawLines[i + 2] || '').trim()).split(/\s/)[0];
				if (!seqRaw) throw new Error(`"${label}": missing sequence line`);
				if (!strRaw || !STRUCT_RE.test(strRaw)) throw new Error(`"${label}": expected dot-bracket structure on line ${i + 3}` + (strRaw ? ` (got "${strRaw.slice(0, 20)}")` : ' (line is empty)'));
				if (strRaw.length !== seqRaw.length) throw new Error(`"${label}": structure length (${strRaw.length}) ≠ sequence length (${seqRaw.length})`);
				records.push({
					label,
					sequence: normalizeSeq(seqRaw),
					structure: strRaw,
				});
				i += 3;
			} else if (SEQ_RE.test(line)) {
				// Header-less record: sequence / structure [/ optional extras]
				const seqRaw = line;
				const label = `structure_${records.length + 1}`;
				const strRaw = stripFE((rawLines[i + 1] || '').trim()).split(/\s/)[0];
				if (!strRaw || !STRUCT_RE.test(strRaw)) throw new Error(`Structure ${records.length + 1}: expected dot-bracket on line ${i + 2}` + (strRaw ? ` (got "${strRaw.slice(0, 20)}")` : ' (line is empty)'));
				if (strRaw.length !== seqRaw.length) throw new Error(`Structure ${records.length + 1}: structure length (${strRaw.length}) ≠ sequence length (${seqRaw.length})`);
				records.push({
					label,
					sequence: normalizeSeq(seqRaw),
					structure: strRaw,
				});
				i += 2;
			} else {
				// Mutation markers, comments, blank-ish lines, must be skipped
				i++;
			}
		}
		if (!records.length) throw new Error('No valid records found');
		return records;
	}
	// Parse an RNA Framework's reactivity XML file produced by rf-norm.
	// Extracts <sequence> and <reactivity> from each <transcript>.
	// Returns [{id, sequence, values: number[]}, ...]
	// NaN and missing entries are stored as null.
	function parseXmlReactivity(text) {
		const parser = new DOMParser();
		const doc = parser.parseFromString(text, 'application/xml');
		if (doc.querySelector('parsererror')) throw new Error('XML parse error: ' + doc.querySelector('parsererror').textContent.slice(0, 120));
		return Array.from(doc.querySelectorAll('transcript')).map(t => {
			const id = t.getAttribute('id') || '';
			const sequence = normalizeSeq((t.querySelector('sequence')?.textContent || '').replace(/\s/g, ''));
			const reactRaw = (t.querySelector('reactivity')?.textContent || '').replace(/\s/g, '');
			const values = reactRaw.split(',').map(v => {
				if (!v || v.toLowerCase() === 'nan') return null;
				const n = parseFloat(v);
				return isNaN(n) ? null : n;
			});
			return {
				id,
				sequence,
				values
			};
		});
	}
	// Parses a custom format tab-separated pair-annotation file.
	// Format: i<TAB>j[<TAB>category] (i and j are 0-based)
	// Lines starting with # are comments.
	// Returns [{i, j, category}], with category = null when not provided.
	function parsePairAnnotFile(text) {
		const lines = text.replace(/\r/g, '').split('\n');
		const pairs = [];
		for (const raw of lines) {
			const line = raw.trim();
			if (!line || line.startsWith('#')) continue;
			const parts = line.split('\t');
			if (parts.length < 2) throw new Error(`expected at least two tab-separated columns: "${line.slice(0, 40)}"`);
			const i = parseInt(parts[0]);
			const j = parseInt(parts[1]);
			if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || j < 0) throw new Error(`Invalid indices at line "${line.slice(0, 40)}"`);
			const category = parts[2]?.trim() || null;
			pairs.push({
				i,
				j,
				category
			});
		}
		if (!pairs.length) throw new Error('no valid pairs found');
		return pairs;
	}
	// Leontis-Westhof base-pair type: "c"/"t" (cis/trans) + the edge each nucleotide
	// uses (W = Watson-Crick, H = Hoogsteen, S = Sugar). Accepts DSSR's "cW-W" spelling.
	function normalizeLw(tok) {
		const t = String(tok ?? '').replace(/[-+]/g, '');
		return /^[ct][WHS]{2}$/.test(t) ? t : null;
	}
	// Residue identifier -> residue number: the last run of digits, ignoring an
	// insertion-code suffix. "A.G1" -> 1, "A.1MA58" -> 58, "A.A/23^A" -> 23, "72" -> 72.
	function lwResNum(tok) {
		const m = String(tok ?? '').split('^')[0].match(/(\d+)(?!.*\d)/);
		return m ? parseInt(m[1], 10) : NaN;
	}
	// Cheap content sniff, so pair-type files are recognized by what they hold rather
	// than by their extension (RNApolis writes .csv/.json, DSSR .txt/.out/.json).
	function looksLikeLayout(text) {
		return /"rfview"\s*:\s*1/.test(String(text).slice(0, 4096));
	}
	function looksLikeLw(text) {
		const head = String(text).slice(0, 8192);
		return /(^|[\s,"'])[ct][WHS]{2}([\s,"']|$)/.test(head) || /"(lw|LW)"\s*:/.test(head);
	}
	// Parses Leontis-Westhof pair-type annotations. Recognized inputs:
	//   RNApolis annotator CSV    nt1,nt2,type,classification-1,classification-2
	//   RNApolis extended DBN     ">strand_A" / "seq ..." / one "cWW ((..))" row per class
	//   DSSR base-pair list       the "nt1 nt2 bp name Saenger LW DSSR" table, dssr-pairs.txt
	//   DSSR / RNApolis JSON      any nested object carrying nt1, nt2 and lw / LW
	//   minimal                   i<TAB>j<TAB>cWW
	// Residue numbers are read as 1-based and returned 0-based: [{i, j, lw}].
	function parseLwFile(text) {
		const out = [];
		const push = (a, b, lw) => {
			if (Number.isInteger(a) && Number.isInteger(b) && a > 0 && b > 0 && a !== b)
				out.push({ i: a - 1, j: b - 1, lw });
		};
		const body = String(text).replace(/\r/g, '').trim();
		if (body.startsWith('{') || body.startsWith('[')) {
			let data;
			try {
				data = JSON.parse(body);
			} catch (e) {
				throw new Error('Cannot parse pair-type file: invalid JSON');
			}
			// A residue is either a printable id ("A.G1") or an RNApolis Residue object
			const resNum = v => (v && typeof v === 'object') ?
				lwResNum(v.auth?.number ?? v.label?.number ?? v.number ?? v.full_name ?? v.name ?? '') :
				lwResNum(v);
			(function walk(node) {
				if (Array.isArray(node)) return node.forEach(walk);
				if (!node || typeof node !== 'object') return;
				const lw = normalizeLw(node.lw ?? node.LW);
				if (lw && node.nt1 !== undefined && node.nt2 !== undefined) push(resNum(node.nt1), resNum(node.nt2), lw);
				for (const v of Object.values(node)) walk(v);
			})(data);
		} else if (/^\s*>strand_/m.test(body) && /^\s*[ct][WHS]{2}\s+\S/m.test(body)) {
			// Extended dot-bracket: one dot-bracket line per LW class, per strand.
			// Strands are concatenated in order of appearance.
			let offset = 0,
				strandLen = 0;
			for (const raw of body.split('\n')) {
				const line = raw.trim();
				if (line.startsWith('>strand_')) {
					offset += strandLen;
					strandLen = 0;
					continue;
				}
				const m = line.match(/^(\S+)\s+(\S+)$/);
				if (!m) continue;
				if (m[1].toLowerCase() === 'seq') {
					strandLen = m[2].length;
					continue;
				}
				const lw = normalizeLw(m[1]);
				if (lw)
					for (const { i, j } of matchBracketPairs(m[2])) push(offset + i + 1, offset + j + 1, lw);
			}
		} else {
			for (const raw of body.split('\n')) {
				const line = raw.trim();
				if (!line || line.startsWith('#')) continue;
				const toks = line.split(/[\s,;]+/);
				const lwIdx = toks.findIndex(t => normalizeLw(t));
				if (lwIdx < 0) continue; // Header, stacking row, prose: no pair type on this line
				// Residue ids carry both letters and digits ("A.G1"); a bare "5 72 cWW"
				// file has none, so fall back to the first two plain integers.
				const ids = toks.filter((t, k) => k !== lwIdx && /[A-Za-z]/.test(t) && /\d/.test(t));
				const pick = ids.length >= 2 ? ids : toks.filter(t => /^\d+$/.test(t));
				if (pick.length < 2) continue;
				push(lwResNum(pick[0]), lwResNum(pick[1]), normalizeLw(toks[lwIdx]));
			}
		}
		if (!out.length) throw new Error('No Leontis-Westhof pair types found (expected RNApolis annotator or DSSR output)');
		const byPair = new Map(); // Last annotation wins for a repeated pair
		for (const q of out) byPair.set(pairKey(q.i, q.j), q);
		return [...byPair.values()];
	}
	// Parses an R-scape covariation .cov file.
	// Data lines start with '*' followed by whitespace-separated columns:
	// <left_pos (1-based)> <right_pos (1-based)> <score> <E-value> <pvalue> <substitutions> <power>
	// Positions are converted to 0-based. Category is derived from E-value:
	// E < 0.05 is "E < 0.05" (green)
	// E < 0.1 is "E < 0.1" (blue)
	// E < 0.2 is "E < 0.2" (purple)
	// E >= 0.2 is "E >= 0.2" (grey)
	function parseCovFile(text) {
		const COV_COLORS = [{
				limit: 0.05,
				label: 'E < 0.05',
				color: '#31a354'
			},
			{
				limit: 0.10,
				label: 'E < 0.1',
				color: '#0969da'
			},
			{
				limit: 0.20,
				label: 'E < 0.2',
				color: '#7c3aed'
			},
			{
				limit: Infinity,
				label: 'E ≥ 0.2',
				color: '#8b949e'
			},
		];
		// Parse header to find column indices for left_pos, right_pos, E-value
		let colLeft = -1, colRight = -1, colEvalue = -1;
		for (const raw of text.replace(/\r/g, '').split('\n')) {
			const line = raw.trim();
			if (!line) continue; // Skip blank lines
			if (!line.startsWith('#')) break; // End of header section
			if (!line.includes('left_pos')) continue;
			const headers = line.replace(/^#+\s*/, '').split(/\s+/);
			headers.forEach((h, i) => {
				if (h === 'left_pos')  colLeft   = i;
				if (h === 'right_pos') colRight  = i;
				if (h === 'E-value')   colEvalue = i;
			});
			break;
		}
		if (colLeft < 0 || colRight < 0 || colEvalue < 0)
			throw new Error('Cannot parse .cov file: missing left_pos/right_pos/E-value header');
		const pairs = [];
		for (const raw of text.replace(/\r/g, '').split('\n')) {
			const line = raw.trim();
			if (line.startsWith('#')) continue;
			if (!line.startsWith('*')) continue; // First col * = significant
			const cols = line.split(/\s+/);
			const left   = parseInt(cols[colLeft]);
			const right  = parseInt(cols[colRight]);
			const evalue = parseFloat(cols[colEvalue]);
			if (!Number.isInteger(left) || !Number.isInteger(right) || left < 1 || right < 1) continue;
			if (isNaN(evalue)) continue;
			const bucket = COV_COLORS.find(b => evalue < b.limit) ?? COV_COLORS[COV_COLORS.length - 1];
			const pair = {
				i: left - 1,
				j: right - 1,
				category: bucket.label,
				_color: bucket.color
			};
			pairs.push(pair);
		}
		if (!pairs.length) throw new Error('No significantly covarying pairs found');
		return pairs;
	}
	// Parse R-scape .helixcov file.
	// Returns all RM_HELIX records. significant=true only for an aggregated E-value marked with "*" (e.g. LANCASTER),
	// with aggregation NONE there is no helix-level significance (R-scape then draws no helix covariation either).
	// Positions returned are 0-based alignment columns.
	function parseHelixCovFile(text) {
		const helices = [];
		let cur = null;
		for (const raw of text.replace(/\r/g, '').split('\n')) {
			const line = raw.trim();
			// RM_HELIX header: # RM_HELIX NESTED 14-20 65-70, nbp = 5 nbp_cov = 5
			const hm = line.match(/^#\s+RM_HELIX\s+(\S+)\s+(\d+)-(\d+)\s+(\d+)-(\d+)(?:,\s*nbp\s*=\s*(\d+))?(?:\s+nbp_cov\s*=\s*(\d+))?/);
			if (hm) {
				const helixType = hm[1];
				const [a, b, c, d] = [2, 3, 4, 5].map(i => parseInt(hm[i]));
				cur = {
					helixType,
					start5p: a - 1,
					end5p: b - 1,
					start3p: Math.min(c, d) - 1,
					end3p: Math.max(c, d) - 1,
					reversed3p: c > d,
					nbp: hm[6] ? +hm[6] : 0,
					nbpCov: hm[7] ? +hm[7] : 0,
					evalue: null,
					pvalue: null,
					significant: false
				};
				helices.push(cur);
				continue;
			}
			if (cur && line.includes('aggregated')) {
				if (line.includes('E-value')) {
					const em = line.match(/E-value:\s*([\d.e+\-]+)\s+P-value:\s*([\d.e+\-]+)/i);
					if (em) {
						cur.evalue = parseFloat(em[1]);
						cur.pvalue = parseFloat(em[2]);
					}
					cur.significant = /\*\s*$/.test(line);
				} else if (line.includes('NONE')) {
					cur.significant = false;
				}
			}
		}
		if (!helices.length) throw new Error('No RM_HELIX records found in .helixcov file');
		return helices;
	}
	// Extracts all base-pair positions from a dot-bracket string as a Set of "i,j" strings (i<j)
	// Match brackets of a dot-bracket / WUSS / Stockholm SS string. Openers are ( [ { < and A-Z,
	// closers ), ], }, > and a-z (Rfam pseudoknot letters). Each bracket type has its own stack and
	// unmatched brackets are ignored. Returns [{i, j, bracket}] (i < j) in closing order.
	function matchBracketPairs(structure) {
		const out = [], stacks = {}, OPEN = { ')': '(', ']': '[', '}': '{', '>': '<' };
		for (let k = 0; k < structure.length; k++) {
			const c = structure[k];
			if (c === '(' || c === '[' || c === '{' || c === '<' || (c >= 'A' && c <= 'Z')) (stacks[c] || (stacks[c] = [])).push(k);
			else {
				const o = OPEN[c] || (c >= 'a' && c <= 'z' ? c.toUpperCase() : null);
				if (o && stacks[o]?.length) out.push({ i: stacks[o].pop(), j: k, bracket: o });
			}
		}
		return out;
	}

	function buildPairsArray(structure) {
		const p = new Int32Array(structure.length).fill(-1);
		for (const { i, j } of matchBracketPairs(structure)) { p[i] = j; p[j] = i; }
		return p;
	}

	function getStructurePairSet(structure) {
		return new Set(matchBracketPairs(structure).map(({ i, j }) => `${i},${j}`));
	}

	// Escape text (labels, file names, category keys from user files) for use inside innerHTML
	// and double-quoted attributes.
	function escHtml(s) {
		return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
	}

	function normalizeSeq(s) {
		return (s || '').toUpperCase().replace(/T/g, 'U');
	}

	function pairKey(i, j) {
		return `${Math.min(i, j)},${Math.max(i, j)}`;
	}
	// Returns error string or null if valid. Pass allowInvalidChars=false to also flag non-dot/non-bracket chars.
	function checkBracketBalance(str, allowInvalidChars = true) {
		const stk = {};
		const mat = {
			')': '(',
			']': '[',
			'}': '{',
			'>': '<',
			...Object.fromEntries(Array.from({
				length: 26
			}, (_, i) => [
				String.fromCharCode(97 + i),
				String.fromCharCode(65 + i)
			])),
		};
		for (let i = 0; i < str.length; i++) {
			const c = str[i];
			if ('([{<'.includes(c) || (c >= 'A' && c <= 'Z')) {
				stk[c] = (stk[c] || 0) + 1;
			} else if (mat[c]) {
				const o = mat[c];
				if (!stk[o]) return `Unmatched '${c}' at position ${i + 1}.`;
				stk[o]--;
			} else if (c !== '.' && !allowInvalidChars) {
				return `Invalid character '${c}' at position ${i + 1}.`;
			}
		}
		for (const [o, n] of Object.entries(stk))
			if (n > 0) return `${n} unclosed '${o}' bracket${n > 1 ? 's' : ''}.`;
		return null;
	}

	// SS-ends support: annotations are stored in trimmed-index space on the base layout and
	// shifted by +trimS when the full (untrimmed) layout is shown, and by -trimS on the way back.
	function shiftIdx(arr, d, keys = ['i', 'j']) {
		if (!arr || !d) return arr;
		return arr.map(p => {
			const r = { ...p };
			for (const k of keys) if (r[k] != null) r[k] += d;
			return r;
		});
	}
	function shiftHelixAnnots(arr, d) {
		if (!arr || !d) return arr;
		return arr.map(h => ({
			...h,
			subHelices: (h.subHelices || []).map(sh => ({ ...sh, pos5p: sh.pos5p.map(p => p + d), pos3p: sh.pos3p.map(p => p + d) })),
			...(h.pkPairs ? { pkPairs: shiftIdx(h.pkPairs, d) } : {}),
		}));
	}
	// {name: [pos, ...]} (ssConsFeatures) or {name: [{i, j}, ...]} (ssConsPkPairs)
	function shiftFeatureMap(obj, d) {
		if (!obj || !d) return obj;
		const out = {};
		for (const [k, v] of Object.entries(obj)) out[k] = v.map(x => typeof x === 'number' ? x + d : { ...x, i: x.i + d, j: x.j + d });
		return out;
	}

	// Group pseudoknot pairs into stems: runs of consecutive i whose partner j steps by plus or minus 1.
	// With structPairs (the nested pairs) and maxBulge > 0, a stem also continues across a bulge of
	// up to maxBulge unpaired bases on one side. The bulged bases are kept in the stem as rows with
	// the other side set to -1 ({i, j: -1} for a 5' bulge, {i: -1, j} for a 3' bulge), so an inset
	// panel draws them in their column without a bond.
	function groupPkStems(pairs, structPairs = null, maxBulge = 0) {
		const stems = [];
		let cur = null;
		const pkEnds = new Set();
		if (maxBulge > 0) for (const ps of pairs) { pkEnds.add(ps.i); pkEnds.add(ps.j); }
		const free = (a, b) => { // Bases a..b (inclusive) are unpaired everywhere
			for (let k = a; k <= b; k++) if (pkEnds.has(k) || (structPairs && structPairs[k] >= 0)) return false;
			return true;
		};
		for (const ps of [...pairs].sort((a, b) => a.i - b.i)) {
			const last = cur?.[cur.length - 1];
			if (last && ps.i === last.i + 1 && (ps.j === last.j - 1 || ps.j === last.j + 1)) { cur.push(ps); continue; }
			if (last && maxBulge > 0 && last.j > last.i) {
				const g5 = ps.i - last.i - 1, g3 = last.j - ps.j - 1;
				if (g5 >= 0 && g3 >= 0 && (g5 === 0 || g3 === 0) && Math.max(g5, g3) <= maxBulge) {
					if (g5 > 0 && free(last.i + 1, ps.i - 1)) {
						for (let k = last.i + 1; k < ps.i; k++) cur.push({ i: k, j: -1, bulge: true });
						cur.push(ps); continue;
					}
					if (g3 > 0 && free(ps.j + 1, last.j - 1)) {
						for (let k = last.j - 1; k > ps.j; k--) cur.push({ i: -1, j: k, bulge: true });
						cur.push(ps); continue;
					}
				}
			}
			stems.push(cur = [ps]);
		}
		return stems;
	}
	// Largest bulge (unpaired bases on one side) an inset stem may span
	const _INSET_MAX_BULGE = 6;

	// Map a 0-based original alignment column to its drawn (rendered) index, from 1-based positionLabels
	function colToRenderedMap(positionLabels) {
		const m = new Map();
		if (positionLabels) positionLabels.forEach((col1, ri) => m.set(col1 - 1, ri));
		return m;
	}

	function remapAnnotPairs(pairs, positionLabels) {
		if (!positionLabels?.length) return pairs;
		const origToRendered = colToRenderedMap(positionLabels);
		if (!pairs.some(p => origToRendered.has(p.i) || origToRendered.has(p.j))) return pairs;
		// Alignment coordinates: an endpoint that is not drawn becomes -1 (reported as invalid)
		return pairs.map(p => ({
			...p,
			i: origToRendered.get(p.i) ?? -1,
			j: origToRendered.get(p.j) ?? -1,
		}));
	}
	// Returns { annotArr, pairAnnotColorMap, invalid } or throws if no valid pairs
	function buildAnnotationArrays(remappedPairs, structPairs, filename, label) {
		const invalid = remappedPairs.filter(({
			i,
			j
		}) => !structPairs.has(pairKey(i, j)));
		const validPairs = remappedPairs.filter(({
			i,
			j
		}) => structPairs.has(pairKey(i, j)));
		if (!validPairs.length) {
			const ex = invalid.slice(0, 3).map(p => `(${p.i},${p.j})`).join(', ');
			throw new Error(`"${filename}": no valid pairs found in structure "${label || 'selected'}"` + (ex ? ` - e.g. ${ex}` : ''));
		}
		const colorMap = buildAnnotColorMapAuto(validPairs);
		const annotArr = validPairs.map(({
			i,
			j,
			category
		}) => ({
			i,
			j,
			key: category ?? ANNOT_MISSING_KEY,
			color: colorMap ? (colorMap[category ?? ANNOT_MISSING_KEY] ?? ANNOT_DEFAULT_COLOR) : ANNOT_DEFAULT_COLOR,
		}));
		const pairAnnotColorMap = colorMap ? Object.entries(colorMap).map(([key, color]) => ({
			key,
			color
		})) : null;
		return {
			validPairs,
			invalid,
			annotArr,
			pairAnnotColorMap
		};
	}
	// Assigns colors to annotation categories
	const ANNOT_PALETTE = ['#0969da', '#1a7f37', '#d1242f', '#bf8700', '#8250df', '#0550ae', '#116329', '#a40e26', '#7d4e00', '#6639ba', '#086f75', '#5c6c00', '#c84801', '#1d6a96', '#5c3d8f', ];
	const ANNOT_MISSING_KEY = '(undefined)';
	const ANNOT_DEFAULT_COLOR = '#0969da';

	function buildAnnotColorMap(pairs) {
		const hasAny = pairs.some(p => p.category !== null);
		if (!hasAny) return null; // If no categories, then single color used
		const cats = [...new Set(pairs.map(p => p.category).filter(Boolean))];
		const map = {};
		cats.forEach((c, i) => {
			map[c] = ANNOT_PALETTE[i % ANNOT_PALETTE.length];
		});
		// Include a visible entry for pairs that have no category
		if (pairs.some(p => p.category === null)) map[ANNOT_MISSING_KEY] = ANNOT_DEFAULT_COLOR;
		return map;
	}
	// Build a colormap from pairs. If pairs carry inline `_color` properties
	// (produced by parseCovFile), use those directly per category.
	// Otherwise delegate to buildAnnotColorMap with the auto-palette.
	function buildAnnotColorMapAuto(pairs) {
		if (pairs.some(p => p._color)) {
			// .cov mode: each category has a fixed color embedded in the pair
			const map = {};
			for (const p of pairs) {
				const key = p.category ?? ANNOT_MISSING_KEY;
				if (!(key in map)) map[key] = p._color || ANNOT_DEFAULT_COLOR;
			}
			return map;
		}
		return buildAnnotColorMap(pairs);
	}

	function injectStyles() {
		if (!document.getElementById(STYLE_ID)) {
			const el = document.createElement('style');
			el.id = STYLE_ID;
			el.textContent = CSS;
			// Insert at the beginning of <head> so any external stylesheet
			// (which appears later in the document) overrides our defaults
			// at equal specificity without needing !important.
			const first = document.head.firstChild;
			if (first) document.head.insertBefore(el, first);
			else document.head.appendChild(el);
		}
	}
	// Math helpers
	function normalizeAngle(angle, fromVal = 0) {
		if (!Number.isFinite(angle)) return angle;
		const toVal = fromVal + 2 * Math.PI;
		let r = angle;
		while (r < fromVal) r += 2 * Math.PI;
		while (r >= toVal) r -= 2 * Math.PI;
		return r;
	}

	function correctHysteresis(angle) {
		let r = normalizeAngle(angle);
		for (const att of HYSTERESIS_ATTRACTORS) {
			if (Math.abs(normalizeAngle(att - r, -Math.PI)) < HYSTERESIS_EPSILON) r = att;
		}
		return r;
	}
	// Same as VARNA's RNA.computeAngle (asin + quadrant correction)
	function computeAngle(cx, cy, px, py) {
		const dist = Math.hypot(px - cx, py - cy);
		if (dist === 0) return 0;
		let angle = Math.asin((py - cy) / dist);
		if (px - cx < 0) angle = Math.PI - angle;
		return angle;
	}

	function rotatePoint(cx, cy, px, py, angle) {
		const oldAngle = computeAngle(cx, cy, px, py);
		const dist = Math.hypot(px - cx, py - cy);
		return {
			x: cx + dist * Math.cos(oldAngle + angle),
			y: cy + dist * Math.sin(oldAngle + angle)
		};
	}

	function objFun(n1, n2, r, bpdist, multidist) {
		return n1 * 2 * Math.asin(bpdist / (2 * r)) + n2 * 2 * Math.asin(multidist / (2 * r)) - 2 * Math.PI;
	}

	function determineRadius(nbHel, nbUnpaired, startRadius, bpdist = BASE_PAIR_DISTANCE, multidist = MULTILOOP_DISTANCE) {
		let xmin = bpdist / 2,
			xmax = 3 * multidist + 1;
		let x = (xmin + xmax) / 2,
			y = 10000,
			numIt = 0;
		while (Math.abs(y) > 1e-5 && numIt < 10000) {
			x = (xmin + xmax) / 2;
			y = objFun(nbHel, nbUnpaired, x, bpdist, multidist);
			const ymin = objFun(nbHel, nbUnpaired, xmax, bpdist, multidist);
			const ymax2 = objFun(nbHel, nbUnpaired, xmin, bpdist, multidist);
			if (ymin > 0) xmax = xmax + (xmax - xmin);
			else if (y <= 0 && ymax2 > 0) xmax = x;
			else if (y >= 0 && ymin < 0) xmin = x;
			else if (ymax2 < 0) {
				xmin = Math.max(xmin - (x - xmin), Math.max(bpdist / 2, multidist / 2));
				xmax = x;
			}
			numIt++;
		}
		return x;
	}
	// Dot-bracket parser
	// Returns:
	// pairs (Int32Array): nested pairs (used for layout + helix tree)
	// pseudoPairs (Array): pseudoknot pairs rendered as dashed lines
	//
	// All bracket types are treated equally: (), [], {}, <>, Aa ... Zz.
	// Nestedness is determined by crossing analysis, not by bracket choice
	function parseDotBracket(structure) {
		const n = structure.length;
		const pairs = new Int32Array(n).fill(-1);
		const pseudoPairs = [];
		// Parse every bracket type into a flat pair list {i, j, bracket} with i < j
		const allPairs = matchBracketPairs(structure);
		// Assign pairs to levels via crossing analysis.
		// Two pairs (a,b) and (c,d) cross (pseudoknot) when a<c<b<d or c<a<d<b.
		// Level 0 = nested (no crossings within level 0), layout uses these.
		// Levels 1+, pseudopairs rendered as dashed lines.
		//
		// Strategy: sort so that '(' bracket pairs come first within the same
		// start position, ensuring the dominant nested structure (conventionally
		// written with round brackets) is preferred for level 0 over pseudoknot
		// annotations written with [], {}, <> or letter pairs.
		//
		// Sort: primary by bracket priority ('(' first), secondary by i position.
		// This ensures round-bracket pairs (the conventional nested structure) are
		// always processed first and claim level 0, regardless of their position in the sequence.
		// Greedy non-crossing set: try each bracket type as primary sort key,
		// plus a pure-position run. Pick whichever yields the largest level-0 set.
		function buildLevel0(sorted) {
			const inSet = new Set();
			const chosen = [];
			for (const p of sorted) {
				const {
					i: a,
					j: b
				} = p;
				let crosses = false;
				for (const op of chosen) {
					if ((op.i < a && a < op.j && op.j < b) ||
						(a < op.i && op.i < b && b < op.j)) {
						crosses = true;
						break;
					}
				}
				if (!crosses) {
					inSet.add(p);
					chosen.push({
						i: a,
						j: b
					});
				}
			}
			return inSet;
		}
		const bracketTypes = [...new Set(allPairs.map(p => p.bracket))];
		let best = buildLevel0(allPairs.slice().sort((a, b) => a.i - b.i));
		for (const bt of bracketTypes) {
			const candidate = buildLevel0(allPairs.slice().sort((a, b) => {
				const pa = a.bracket === bt ? 0 : 1;
				const pb = b.bracket === bt ? 0 : 1;
				return pa !== pb ? pa - pb : a.i - b.i;
			}));
			if (candidate.size > best.size) best = candidate;
		}
		const inLevel0 = new Set(allPairs.map((p, i) => best.has(p) ? i : -1).filter(i => i >= 0));
		const levels = new Array(allPairs.length).fill(0);
		for (let idx = 0; idx < allPairs.length; idx++) {
			if (inLevel0.has(idx)) {
				levels[idx] = 0;
				continue;
			}
			const {
				i: a,
				j: b
			} = allPairs[idx];
			for (let lvl = 1;; lvl++) {
				let ok = true;
				for (let prev = 0; prev < idx; prev++) {
					if (levels[prev] !== lvl) continue;
					const {
						i: c,
						j: d
					} = allPairs[prev];
					if ((c < a && a < d && d < b) || (a < c && c < b && b < d)) {
						ok = false;
						break;
					}
				}
				if (ok) {
					levels[idx] = lvl;
					break;
				}
			}
		}
		// Level 0, nested pairs, others are pseudoPairs
		for (let idx = 0; idx < allPairs.length; idx++) {
			const {
				i,
				j,
				bracket
			} = allPairs[idx];
			if (levels[idx] === 0) {
				pairs[i] = j;
				pairs[j] = i;
			} else pseudoPairs.push({
				i,
				j,
				bracket
			});
		}
		return {
			pairs,
			pseudoPairs
		};
	}
	// Radiate layout (port of VARNA's RNA.drawRNARadiate / drawLoop)
	function drawRNARadiate(pairs, n, dirAngle = -1.0, flatExteriorLoop = true, straightBulges = true, chooseSides = true) {
		const coords = Array.from({
			length: n
		}, () => ({
			x: 0,
			y: 0
		}));
		const centers = Array.from({
			length: n
		}, () => ({
			x: 0,
			y: 0
		}));
		const angles = new Float64Array(n);

		function drawLoop(i, j, x, y, dir) {
			if (i > j) return;
			if (pairs[i] === j) {
				const na = Math.PI / 2;
				centers[i] = {
					x,
					y
				};
				centers[j] = {
					x,
					y
				};
				coords[i] = {
					x: x + BASE_PAIR_DISTANCE * Math.cos(dir - na) / 2,
					y: y + BASE_PAIR_DISTANCE * Math.sin(dir - na) / 2
				};
				coords[j] = {
					x: x + BASE_PAIR_DISTANCE * Math.cos(dir + na) / 2,
					y: y + BASE_PAIR_DISTANCE * Math.sin(dir + na) / 2
				};
				drawLoop(i + 1, j - 1, x + LOOP_DISTANCE * Math.cos(dir), y + LOOP_DISTANCE * Math.sin(dir), dir);
				return;
			}
			const basesML = [],
				helices = [];
			let k = i;
			while (k <= j) {
				const l = pairs[k];
				if (l > k) {
					basesML.push(k, l);
					helices.push(k);
					k = l + 1;
				} else {
					basesML.push(k);
					k++;
				}
			}
			const mlSize = basesML.length + 2;
			const numHel = helices.length + 1;
			const totalLen = MULTILOOP_DISTANCE * (mlSize - numHel) + BASE_PAIR_DISTANCE * numHel;
			let mlR, aiBP, aiML;
			if (mlSize > 3) {
				mlR = determineRadius(numHel, mlSize - numHel, totalLen / (2 * Math.PI));
				aiBP = -2 * Math.asin(BASE_PAIR_DISTANCE / (2 * mlR));
				aiML = -2 * Math.asin(MULTILOOP_DISTANCE / (2 * mlR));
			} else {
				mlR = 35;
				aiBP = -2 * Math.asin(BASE_PAIR_DISTANCE / (2 * mlR));
				aiML = (-2 * Math.PI - aiBP) / 2;
			}
			const centerDist = Math.sqrt(Math.max(mlR * mlR - (BASE_PAIR_DISTANCE / 2) ** 2, 0)) - LOOP_DISTANCE;
			const mlCenter = {
				x: x + centerDist * Math.cos(dir),
				y: y + centerDist * Math.sin(dir)
			};
			// Angles of the loop bases. Snapping helices to the 45-degree attractors shifts every
			// helix after it, and in a large loop the shifts can add up until a helix passes the
			// closing pair: the unpaired bases of that gap then wrap around the whole circle. Such
			// a loop is laid out again without snapping.
			const assignAngles = snap => {
				let baseAngle = dir + Math.PI + 0.5 * aiBP + aiML;
				const currUnpaired = [];
				let currInterval = {
					second: baseAngle - aiML
				};
				const intervals = [];
				for (let ki = basesML.length - 1; ki >= 0; ki--) {
					const l = basesML[ki];
					centers[l] = mlCenter;
					const paired = (pairs[l] !== -1);
					const paired3 = paired && (pairs[l] < l);
					const paired5 = paired && !paired3;
					if (paired3) {
						baseAngle = (numHel === 2 && straightBulges) ? dir - aiBP / 2 : snap ? correctHysteresis(baseAngle + aiBP / 2) - aiBP / 2 : baseAngle;
						currInterval.first = baseAngle;
						intervals.push({
							unpaired: [...currUnpaired],
							interval: {
								...currInterval
							}
						});
						currInterval = {};
						currUnpaired.length = 0;
					} else if (paired5) {
						currInterval.second = baseAngle;
					} else {
						currUnpaired.push(l);
					}
					angles[l] = baseAngle;
					baseAngle += (paired3 ? aiBP : aiML);
				}
				currInterval.first = dir - Math.PI - 0.5 * aiBP;
				intervals.push({
					unpaired: [...currUnpaired],
					interval: {
						...currInterval
					}
				});
				return intervals;
			};
			let intervals = assignAngles(true);
			const wrapped = intervals.some(({ unpaired, interval }) => {
				const span = normalizeAngle(interval.second, interval.first) - interval.first;
				return span > Math.PI && span > 2 * (unpaired.length + 1) * Math.abs(aiML);
			});
			if (wrapped) intervals = assignAngles(false);
			for (const {
					unpaired,
					interval
				}
				of intervals) {
				const mina = interval.first;
				const maxa = normalizeAngle(interval.second, mina);
				for (let ni = 0; ni < unpaired.length; ni++) {
					const ratio = (1 + ni) / (1 + unpaired.length);
					angles[unpaired[ni]] = mina + (1 - ratio) * (maxa - mina);
				}
			}
			for (let ki = basesML.length - 1; ki >= 0; ki--) {
				const l = basesML[ki];
				coords[l] = {
					x: mlCenter.x + mlR * Math.cos(angles[l]),
					y: mlCenter.y + mlR * Math.sin(angles[l])
				};
			}
			for (const hBase of helices) {
				const hPair = pairs[hBase];
				const newAngle = (angles[hBase] + angles[hPair]) / 2;
				drawLoop(hBase + 1, hPair - 1, LOOP_DISTANCE * Math.cos(newAngle) + (coords[hBase].x + coords[hPair].x) / 2, LOOP_DISTANCE * Math.sin(newAngle) + (coords[hBase].y + coords[hPair].y) / 2, newAngle);
			}
		}
		if (flatExteriorLoop) {
			const da = dirAngle + 1.0 - Math.PI / 2;
			const vx = -Math.sin(da),
				vy = Math.cos(da);
			let px = 0,
				py = 0,
				i = 0;
			while (i < n) {
				coords[i] = {
					x: px,
					y: py
				};
				centers[i] = {
					x: px + BASE_PAIR_DISTANCE * vy,
					y: py - BASE_PAIR_DISTANCE * vx
				};
				const j = pairs[i];
				if (j > i) {
					drawLoop(i, j, px + BASE_PAIR_DISTANCE * vx / 2, py + BASE_PAIR_DISTANCE * vy / 2, da);
					centers[i] = {
						x: coords[i].x + BASE_PAIR_DISTANCE * vy,
						y: py - BASE_PAIR_DISTANCE * vx
					};
					i = j;
					px += BASE_PAIR_DISTANCE * vx;
					py += BASE_PAIR_DISTANCE * vy;
					centers[i] = {
						x: coords[i].x + BASE_PAIR_DISTANCE * vy,
						y: py - BASE_PAIR_DISTANCE * vx
					};
				}
				px += MULTILOOP_DISTANCE * vx;
				py += MULTILOOP_DISTANCE * vy;
				i++;
			}
			// Each helix of the exterior loop can stand on either side of the flat backbone:
			// put it below when that removes clashes with its neighbours
			if (chooseSides) chooseExteriorSides(coords, centers, pairs, n, vx, vy);
		} else {
			drawLoop(0, n - 1, 0, 0, dirAngle);
		}
		return {
			coords,
			centers,
			pairs,
			n
		};
	}
	// Clash counting shared by the exterior-loop layout steps below. A clash is a pair of
	// backbone segments that cross (2 points) or two bases closer than a base diameter (1 point).
	// A spatial grid over the current coords keeps every query local, rebuild() refreshes the grid
	// after coords change. clashes(a, b, pts, other) scores bases a..b drawn at pts (pts[k - a] is
	// base k) against the bases for which other(q) is true.
	function exteriorClashScorer(coords, n) {
		const CLOSE = 25; // Bases closer than this overlap (base circles are about 24 wide, spacing is 35 or more)
		const CELL = 70;
		const key = (x, y) => Math.floor(x / CELL) + ',' + Math.floor(y / CELL);
		let grid;
		const rebuild = () => {
			grid = new Map();
			for (let k = 0; k < n; k++) {
				const kk = key(coords[k].x, coords[k].y);
				let cell = grid.get(kk);
				if (!cell) grid.set(kk, cell = []);
				cell.push(k);
			}
		};
		const near = (x0, y0, x1, y1, visit) => {
			const cx0 = Math.floor((Math.min(x0, x1) - CLOSE) / CELL), cx1 = Math.floor((Math.max(x0, x1) + CLOSE) / CELL);
			const cy0 = Math.floor((Math.min(y0, y1) - CLOSE) / CELL), cy1 = Math.floor((Math.max(y0, y1) + CLOSE) / CELL);
			for (let gx = cx0; gx <= cx1; gx++)
				for (let gy = cy0; gy <= cy1; gy++) {
					const cell = grid.get(gx + ',' + gy);
					if (cell) for (const q of cell) visit(q);
				}
		};
		const cross = (ox, oy, ax, ay, bx, by) => (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
		const segsCross = (p1, p2, p3, p4) => {
			const d1 = cross(p3.x, p3.y, p4.x, p4.y, p1.x, p1.y), d2 = cross(p3.x, p3.y, p4.x, p4.y, p2.x, p2.y);
			const d3 = cross(p1.x, p1.y, p2.x, p2.y, p3.x, p3.y), d4 = cross(p1.x, p1.y, p2.x, p2.y, p4.x, p4.y);
			return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
		};
		const clashes = (a, b, pts, other, ignoreSegs = null) => {
			let score = 0;
			for (let k = a; k <= b; k++) {
				const p = pts[k - a];
				near(p.x, p.y, p.x, p.y, q => {
					if (other(q) && Math.abs(q - k) > 1 && Math.hypot(coords[q].x - p.x, coords[q].y - p.y) < CLOSE) score++;
				});
				if (k === b) continue;
				const p2 = pts[k + 1 - a];
				const seen = new Set();
				near(p.x, p.y, p2.x, p2.y, q => {
					for (const s of [q - 1, q]) {
						if (s < 0 || s + 1 >= n || seen.has(s) || !other(s) || !other(s + 1) || ignoreSegs?.has(s)) continue;
						seen.add(s);
						if (segsCross(p, p2, coords[s], coords[s + 1])) score += 2;
					}
				});
			}
			return score;
		};
		rebuild();
		return { rebuild, clashes };
	}
	// The helices standing directly on the exterior loop, as [first, last] base index pairs
	function exteriorComponents(pairs, n) {
		const comps = [];
		for (let i = 0; i < n; i++) {
			if (pairs[i] > i) { comps.push([i, pairs[i]]); i = pairs[i]; }
		}
		return comps;
	}
	// Radiate draws every helix of the exterior loop on the same side of the (flat) backbone.
	// Mirroring a helix with everything it encloses across the backbone line keeps it a valid
	// drawing, so each one is placed on the side where it clashes least with the rest. A first
	// pass goes 5' to 3', then refinement passes try the largest helices first until nothing
	// moves. A helix only moves below when that strictly lowers its clashes, so structures
	// without overlaps keep the classic all-above look. The line goes through the origin along
	// (vx, vy).
	function chooseExteriorSides(coords, centers, pairs, n, vx, vy) {
		const comps = exteriorComponents(pairs, n);
		if (comps.length < 2) return;
		const { rebuild, clashes } = exteriorClashScorer(coords, n);
		const mirror = p => { const t = 2 * (p.x * vx + p.y * vy); return { x: t * vx - p.x, y: t * vy - p.y }; };
		const flip = (a, b, alt) => {
			for (let k = a; k <= b; k++) {
				coords[k] = alt[k - a];
				centers[k] = mirror(centers[k]);
			}
			rebuild();
		};
		// First pass, 5' to 3': each helix takes the side where it clashes least with the helices
		// already placed, so neighbours alternate when they would collide
		for (const [a, b] of comps) {
			const cur = coords.slice(a, b + 1);
			const alt = cur.map(mirror);
			const before = q => q < a;
			if (clashes(a, b, alt, before) < clashes(a, b, cur, before)) flip(a, b, alt);
		}
		// Then refine against everything, largest helices first, until nothing moves
		comps.sort((c1, c2) => (c2[1] - c2[0]) - (c1[1] - c1[0]));
		for (let pass = 0; pass < 4; pass++) {
			let moved = false;
			for (const [a, b] of comps) {
				const cur = coords.slice(a, b + 1);
				const alt = cur.map(mirror);
				const others = q => q < a || q > b;
				if (clashes(a, b, alt, others) < clashes(a, b, cur, others)) {
					flip(a, b, alt);
					moved = true;
				}
			}
			if (!moved) break;
		}
	}
	// Extended Radiate: the Radiate drawing (sides already chosen) where helices of the exterior
	// loop that still collide with what precedes them are pushed along the line. Structure that
	// ends up over a stretched segment is not a collision: the stretched line is drawn in pieces,
	// interrupted where other bases or backbone cross it (see _stretchedPieces). All of the extra
	// length goes into one backbone segment between the two helices, the middle one of the
	// unpaired stretch (or the single bond when the helices are adjacent). The segment grows in
	// steps until the helix and everything 5' of the segment no longer clash, and every stretched
	// segment is reported in `stretched` (segment i joins bases i and i + 1) so it can be drawn
	// thicker. Helices inside a loop sit on a circle and are left as they are. Unlike Radiate, every
	// helix stays above the line: one is mirrored below only when stretching alone cannot separate
	// it within MAX_STEPS, and the stretch is then tried again from the mirrored position.
	function drawRNAExtRadiate(pairs, n, dirAngle = -1.0, allowMirror = false) {
		// With allowMirror the Radiate side choice runs first (helices go below the line where
		// that avoids clashes) and only what still collides is stretched
		const result = drawRNARadiate(pairs, n, dirAngle, true, true, allowMirror);
		const { coords, centers } = result;
		const stretched = new Map();
		const comps = exteriorComponents(pairs, n);
		if (comps.length >= 2) {
			const da = dirAngle + 1.0 - Math.PI / 2;
			const vx = -Math.sin(da), vy = Math.cos(da);
			const STEP = BASE_PAIR_DISTANCE / 2, MAX_STEPS = 1000;
			const MARGIN_STEPS = 2; // Once clear, keep going this much further so the helices do not touch
			const { rebuild, clashes } = exteriorClashScorer(coords, n);
			// Loop centres are shared objects (one per loop), so they are replaced, not mutated
			const shift = (seg, sign = 1) => {
				const ddx = sign * STEP * vx, ddy = sign * STEP * vy;
				for (let k = seg + 1; k < n; k++) {
					coords[k] = { x: coords[k].x + ddx, y: coords[k].y + ddy };
					centers[k] = { x: centers[k].x + ddx, y: centers[k].y + ddy };
				}
				rebuild();
			};
			const mirror = p => { const t = 2 * (p.x * vx + p.y * vy); return { x: t * vx - p.x, y: t * vy - p.y }; };
			for (let d = 1; d < comps.length; d++) {
				const [a, b] = comps[d];
				const pb = comps[d - 1][1];
				const seg = pb + Math.floor((a - pb) / 2);
				const before = q => q <= seg;
				// Crossing an already stretched line does not count: the line is drawn with a gap there
				const clashing = () => clashes(seg + 1, b, coords.slice(seg + 1, b + 1), before, stretched) > 0;
				const stretch = () => {
					let steps = 0;
					while (steps < MAX_STEPS && clashing()) { shift(seg); steps++; }
					return steps;
				};
				let steps = stretch();
				if (steps >= MAX_STEPS && clashing()) {
					// Stretching alone cannot free this helix: mirror it below the line and try again
					for (let m = 0; m < steps; m++) shift(seg, -1);
					for (let k = a; k <= b; k++) { coords[k] = mirror(coords[k]); centers[k] = mirror(centers[k]); }
					rebuild();
					steps = stretch();
				}
				if (steps) {
					for (let m = 0; m < MARGIN_STEPS; m++) shift(seg);
					steps += MARGIN_STEPS;
					stretched.set(seg, steps * STEP);
				}
			}
		}
		result.stretched = stretched.size ? stretched : null;
		return result;
	}
	// NAView hybrid layout
	// Flat exterior loop (VARNA radiate) + size-proportional angle allocation at
	// every internal junction (NAView principle).
	//
	// The key insight of NAView: at a multi-loop junction, each outgoing helix
	// receives an angular sector proportional to its sub-tree size. A stem leading
	// to 80 bases gets 8x more arc than one leading to 10 bases. The loop radius is
	// then the minimum that keeps every chord >= the required distance, so the circle
	// expands as needed instead of forcing elements to overlap.
	//
	// Contrast with radiate: every helix gets the same fixed arc regardless of size,
	// so large sub-trees always crash into each other on complex structures.
	//
	// NAView (port of Ivo Hofacker's adaptation of Bruccoleri & Heinrich original algorithm),
	// adapted to enable helix rotation in a Radiate-like fashion
	//
	// Key differences from the radiate layout:
	// Angles are derived from the sequential position of each region on a
	// conceptual full-circle, not from sub-tree sizes or unpaired-base counts.
	// The most-connected loop is drawn at the centre, not the exterior loop.
	// The loop radius is chosen by least-squares to minimise deviation from
	// unit base-separation, crowded segments are "extruded" outside the circle.
	// Produces near-overlap-free layouts for complex multi-junction structures.
	function drawRNANAView(pairs, n) {
		var PI = Math.PI;
		var ANUM = 9999.0;
		var LENCUT = 0.5;
		var SCALE = BASE_PAIR_DISTANCE; // 1 NAView unit = BASE_PAIR_DISTANCE scene units
		// 1-indexed bases array (index 0 = virtual origin)
		var bases = [];
		for (var bi = 0; bi <= n; bi++) {
			bases.push({
				mate: 0,
				x: ANUM,
				y: ANUM,
				extracted: false,
				region: null,
				loopCenter: null
			});
		}
		var npairs = 0;
		for (var i = 1; i <= n; i++) {
			bases[i].mate = (pairs[i - 1] === -1) ? 0 : pairs[i - 1] + 1;
			if (bases[i].mate > i) npairs++;
		}
		if (npairs === 0) {
			bases[1].mate = n;
			bases[n].mate = 1;
		}
		// find_regions
		// A region is a maximal stack of consecutive base pairs (i,j), (i+1,j-1), etc.
		var regions = [];
		var mark = new Uint8Array(n + 1);
		for (var i = 0; i <= n; i++) {
			var mate = bases[i].mate;
			if (mate && !mark[i]) {
				var reg = {
					start1: i,
					end1: 0,
					start2: 0,
					end2: mate
				};
				mark[i] = mark[mate] = 1;
				bases[i].region = bases[mate].region = reg;
				var ii = i + 1,
					m = mate - 1;
				while (ii < m && bases[ii].mate === m) {
					mark[ii] = mark[m] = 1;
					bases[ii].region = bases[m].region = reg;
					ii++;
					m--;
				}
				reg.end1 = ii - 1;
				reg.start2 = m + 1;
				regions.push(reg);
			}
		}
		// construct_loop
		// Builds a loop-graph recursively starting from ibase.
		var loops = [];

		function constructLoop(ibase) {
			var retloop = {
				nconnection: 0,
				connections: [],
				depth: 0,
				number: loops.length + 1,
				radius: 0,
				x: 0,
				y: 0,
				mark: false
			};
			loops.push(retloop);
			var i = ibase;
			do {
				var mate = bases[i].mate;
				if (mate !== 0) {
					var rp = bases[i].region;
					if (!bases[rp.start1].extracted) {
						var lp;
						if (i === rp.start1) {
							bases[rp.start1].extracted = bases[rp.end1].extracted = bases[rp.start2].extracted = bases[rp.end2].extracted = true;
							lp = constructLoop(rp.end1 < n ? rp.end1 + 1 : 0);
						} else {
							bases[rp.start1].extracted = bases[rp.end1].extracted = bases[rp.start2].extracted = bases[rp.end2].extracted = true;
							lp = constructLoop(rp.end2 < n ? rp.end2 + 1 : 0);
						}
						// Connection from retloop to lp
						var cp1 = {
							loop: lp,
							region: rp,
							start: i === rp.start1 ? rp.start1 : rp.start2,
							end: i === rp.start1 ? rp.end2 : rp.end1,
							xrad: 0,
							yrad: 0,
							angle: 0,
							extruded: false,
							broken: false
						};
						retloop.connections.push(cp1);
						retloop.nconnection++;
						// Connection from lp to retloop
						var cp2 = {
							loop: retloop,
							region: rp,
							start: i === rp.start1 ? rp.start2 : rp.start1,
							end: i === rp.start1 ? rp.end1 : rp.end2,
							xrad: 0,
							yrad: 0,
							angle: 0,
							extruded: false,
							broken: false
						};
						lp.connections.push(cp2);
						lp.nconnection++;
					}
					i = mate;
				}
				if (++i > n) i = 0;
			} while (i !== ibase);
			return retloop;
		}
		constructLoop(0);
		// depth + find_central_loop
		function getDepth(lp) {
			if (lp.nconnection <= 1) return 0;
			if (lp.mark) return -1;
			lp.mark = true;
			var ret = 0,
				count = 0;
			for (var ci = 0; ci < lp.nconnection; ci++) {
				var d = getDepth(lp.connections[ci].loop);
				if (d >= 0) {
					if (++count === 1) ret = d;
					else if (d < ret) ret = d;
				}
			}
			lp.mark = false;
			return ret + 1;
		}
		for (var li = 0; li < loops.length; li++) {
			for (var lj = 0; lj < loops.length; lj++) loops[lj].mark = false;
			loops[li].depth = getDepth(loops[li]);
		}
		var root = loops[0],
			maxconn = 0,
			maxdepth = -1;
		for (var li = 0; li < loops.length; li++) {
			var lp = loops[li];
			if (lp.nconnection > maxconn || (lp.nconnection === maxconn && lp.depth > maxdepth)) {
				maxconn = lp.nconnection;
				maxdepth = lp.depth;
				root = lp;
			}
		}
		// determine_radius
		function naviewDetermineRadius(lp) {
			var RT2_2 = 0.7071068;
			var radius, mindit, sumn, sumd, imindit, restart;
			do {
				restart = false;
				mindit = 1e10;
				sumn = 0;
				sumd = 0;
				imindit = 0;
				for (var i = 0; i < lp.nconnection; i++) {
					var cp = lp.connections[i];
					var j = (i + 1) % lp.nconnection;
					var cpnext = lp.connections[j];
					var end = cp.end,
						start = cpnext.start;
					if (start <= end) start += n + 1;
					var dt = cpnext.angle - cp.angle;
					if (dt <= 0) dt += 2 * PI;
					var ci = cp.extruded ? (dt <= PI / 2 ? 2.0 : 1.5) : (start - end);
					sumn += dt * (1.0 / ci + 1.0);
					sumd += dt * dt / ci;
					var dit = dt / ci;
					if (dit < mindit && !cp.extruded && ci > 1.0) {
						mindit = dit;
						imindit = i;
					}
				}
				radius = sumn / sumd;
				if (radius < RT2_2) radius = RT2_2;
				if (mindit * radius < LENCUT) {
					lp.connections[imindit].extruded = true;
					restart = true;
				}
			} while (restart);
			if (lp.radius > 0) radius = lp.radius;
			else lp.radius = radius;
		}
		// find_center_for_arc
		function findCenterForArc(nn, b) {
			var hhi = (nn + 1) / PI;
			var hlow = b < 1 ? 0 : -hhi - b / (nn + 1.000001 - b);
			var h, r, disc, theta, phi, e;
			var iter = 0;
			do {
				h = (hhi + hlow) / 2;
				r = Math.sqrt(h * h + b * b / 4);
				disc = 1 - 0.5 / (r * r);
				if (disc > 1) disc = 1;
				if (disc < -1) disc = -1;
				theta = Math.acos(disc);
				phi = Math.acos(Math.min(1, Math.max(-1, h / r)));
				e = theta * (nn + 1) + 2 * phi - 2 * PI;
				if (e > 0) hlow = h;
				else hhi = h;
			} while (Math.abs(e) > 0.0001 && ++iter < 500);
			return {
				h: iter < 500 ? h : 0,
				theta: iter < 500 ? theta : 0
			};
		}
		// construct_circle_segment
		function constructCircleSegment(start, end) {
			var dx = bases[end].x - bases[start].x;
			var dy = bases[end].y - bases[start].y;
			var rr = Math.sqrt(dx * dx + dy * dy);
			var l = end - start;
			if (l < 0) l += n + 1;
			if (rr >= l) {
				dx /= rr;
				dy /= rr;
				for (var j = 1; j < l; j++) {
					var idx = start + j;
					if (idx > n) idx -= n + 1;
					bases[idx].x = bases[start].x + dx * j / l;
					bases[idx].y = bases[start].y + dy * j / l;
				}
			} else {
				var arc = findCenterForArc(l - 1, rr);
				dx /= rr;
				dy /= rr;
				var midx = bases[start].x + dx * rr / 2;
				var midy = bases[start].y + dy * rr / 2;
				var xn = dy,
					yn = -dx;
				var nrx = midx + arc.h * xn,
					nry = midy + arc.h * yn;
				var mx = bases[start].x - nrx,
					my = bases[start].y - nry;
				var arcR = Math.sqrt(mx * mx + my * my);
				var a = Math.atan2(my, mx);
				for (var j = 1; j < l; j++) {
					var idx = start + j;
					if (idx > n) idx -= n + 1;
					bases[idx].x = nrx + arcR * Math.cos(a + j * arc.theta);
					bases[idx].y = nry + arcR * Math.sin(a + j * arc.theta);
				}
			}
		}
		// construct_extruded_segment
		function constructExtrudedSegment(cp, cpnext) {
			var astart = cp.angle;
			var aend1 = cpnext.angle;
			var aend2 = aend1 < astart ? aend1 + 2 * PI : aend1;
			var aave = (astart + aend2) / 2;
			var start = cp.end,
				end = cpnext.start;
			var num = end - start;
			if (num < 0) num += n + 1;
			var da = ((cpnext.angle - cp.angle) + 2 * PI) % (2 * PI);
			if (num === 2) {
				constructCircleSegment(start, end);
				return;
			}
			var dx = bases[end].x - bases[start].x;
			var dy = bases[end].y - bases[start].y;
			var rr = Math.sqrt(dx * dx + dy * dy);
			dx /= rr;
			dy /= rr;
			if (rr >= 1.5 && da <= PI / 2) {
				var ns = start + 1;
				if (ns > n) ns -= n + 1;
				var ne = end - 1;
				if (ne < 0) ne += n + 1;
				bases[ns].x = bases[start].x + 0.5 * dx;
				bases[ns].y = bases[start].y + 0.5 * dy;
				bases[ne].x = bases[end].x - 0.5 * dx;
				bases[ne].y = bases[end].y - 0.5 * dy;
				start = ns;
				end = ne;
			}
			var collision, safetyCount = 0;
			do {
				collision = false;
				constructCircleSegment(start, end);
				var ns2 = start + 1;
				if (ns2 > n) ns2 -= n + 1;
				var ddx = bases[ns2].x - bases[start].x,
					ddy = bases[ns2].y - bases[start].y;
				var a1 = Math.atan2(ddy, ddx);
				if (a1 < 0) a1 += 2 * PI;
				var dac = a1 - astart;
				if (dac < 0) dac += 2 * PI;
				if (dac > PI) collision = true;
				var ne2 = end - 1;
				if (ne2 < 0) ne2 += n + 1;
				ddx = bases[ne2].x - bases[end].x;
				ddy = bases[ne2].y - bases[end].y;
				var a2 = Math.atan2(ddy, ddx);
				if (a2 < 0) a2 += 2 * PI;
				dac = aend1 - a2;
				if (dac < 0) dac += 2 * PI;
				if (dac > PI) collision = true;
				if (collision) {
					var ac1 = Math.min(aave, astart + 0.5);
					bases[ns2].x = bases[start].x + Math.cos(ac1);
					bases[ns2].y = bases[start].y + Math.sin(ac1);
					start = ns2;
					var ac2 = Math.max(aave, aend2 - 0.5);
					bases[ne2].x = bases[end].x + Math.cos(ac2);
					bases[ne2].y = bases[end].y + Math.sin(ac2);
					end = ne2;
					num -= 2;
				}
			} while (collision && num > 1 && ++safetyCount < 50);
		}
		// generate_region
		function generateRegion(cp) {
			var rp = cp.region;
			var start = (cp.start === rp.start1) ? rp.start1 : rp.start2;
			var end = (cp.start === rp.start1) ? rp.end1 : rp.end2;
			for (var i = start + 1; i <= end; i++) {
				var l = i - start;
				bases[i].x = bases[cp.start].x + l * cp.xrad;
				bases[i].y = bases[cp.start].y + l * cp.yrad;
				var mate = bases[i].mate;
				bases[mate].x = bases[cp.end].x + l * cp.xrad;
				bases[mate].y = bases[cp.end].y + l * cp.yrad;
			}
		}
		// connectedConnection
		function connectedConnection(cp, cpnext) {
			return cp.extruded || (cp.end + 1 === cpnext.start);
		}
		// findIcMiddle
		function findIcMiddle(icstart, icend, anchorConn, acp, lp) {
			var count = 0,
				ret = -1,
				ic = icstart,
				done = false;
			while (!done) {
				if (++count > lp.nconnection * 2) break;
				if (anchorConn !== null && lp.connections[ic] === acp) ret = ic;
				done = (ic === icend);
				if (++ic >= lp.nconnection) ic = 0;
			}
			if (ret === -1) {
				ic = icstart;
				for (var i = 1; i < Math.floor((count + 1) / 2); i++) {
					if (++ic >= lp.nconnection) ic = 0;
				}
				ret = ic;
			}
			return ret;
		}
		// traverse_loop
		function traverseLoop(lp, anchorConnection) {
			var angleinc = 2 * PI / (n + 1);
			var acp = null,
				icroot = -1;
			// Compute theoretical angles from sequential position
			for (var ic = 0; ic < lp.nconnection; ic++) {
				var cp = lp.connections[ic];
				var xs = -Math.sin(angleinc * cp.start),
					ys = Math.cos(angleinc * cp.start);
				var xe = -Math.sin(angleinc * cp.end),
					ye = Math.cos(angleinc * cp.end);
				var xn = ye - ys,
					yn = xs - xe;
				var r = Math.sqrt(xn * xn + yn * yn);
				cp.xrad = xn / r;
				cp.yrad = yn / r;
				cp.angle = Math.atan2(yn, xn);
				if (cp.angle < 0) cp.angle += 2 * PI;
				if (anchorConnection !== null && anchorConnection.region === cp.region) {
					acp = cp;
					icroot = ic;
				}
			}
			// Outer loop to handle set_radius restarts (from C's goto)
			var globalRestart;
			do {
				globalRestart = false;
				naviewDetermineRadius(lp);
				var radius = lp.radius;
				var xc, yc;
				if (anchorConnection === null) {
					xc = 0;
					yc = 0;
				} else {
					var xo = (bases[acp.start].x + bases[acp.end].x) / 2;
					var yo = (bases[acp.start].y + bases[acp.end].y) / 2;
					xc = xo - radius * acp.xrad;
					yc = yo - radius * acp.yrad;
				}
				// Find start of first connected-connector block
				var icstart;
				if (icroot === -1) icstart = 0;
				else icstart = icroot;
				var cp = lp.connections[icstart];
				var count = 0,
					done = false;
				do {
					var j = icstart - 1;
					if (j < 0) j = lp.nconnection - 1;
					var cpprev = lp.connections[j];
					if (!connectedConnection(cpprev, cp)) {
						done = true;
					} else {
						icstart = j;
						cp = cpprev;
					}
					if (++count > lp.nconnection) {
						// All connected: break at max angular gap
						var maxang = -1,
							imaxloop = 0;
						for (var ic2 = 0; ic2 < lp.nconnection; ic2++) {
							var j2 = (ic2 + 1) % lp.nconnection;
							var ac2 = lp.connections[j2].angle - lp.connections[ic2].angle;
							if (ac2 < 0) ac2 += 2 * PI;
							if (ac2 > maxang) {
								maxang = ac2;
								imaxloop = ic2;
							}
						}
						icstart = (imaxloop + 1) % lp.nconnection;
						lp.connections[imaxloop].broken = true;
						done = true;
					}
				} while (!done);
				var done_all = false,
					icstart1 = icstart;
				while (!done_all && !globalRestart) {
					count = 0;
					done = false;
					var icend = icstart,
						rooted = false;
					while (!done) {
						if (icend === icroot) rooted = true;
						var j3 = (icend + 1) % lp.nconnection;
						if (connectedConnection(lp.connections[icend], lp.connections[j3])) {
							if (++count >= lp.nconnection) break;
							icend = j3;
						} else {
							done = true;
						}
					}
					var icmiddle = findIcMiddle(icstart, icend, anchorConnection, acp, lp);
					var icup = icmiddle,
						icdown = icmiddle;
					done = false;
					var direction = 0;
					while (!done) {
						var ic3 = (direction < 0) ? icup : (direction === 0 ? icmiddle : icdown);
						if (ic3 >= 0) {
							var cpX = lp.connections[ic3];
							if (anchorConnection === null || acp !== cpX) {
								if (direction === 0) {
									var ha = Math.asin(Math.min(1, 0.5 / radius));
									bases[cpX.start].x = xc + radius * Math.cos(cpX.angle - ha);
									bases[cpX.start].y = yc + radius * Math.sin(cpX.angle - ha);
									bases[cpX.end].x = xc + radius * Math.cos(cpX.angle + ha);
									bases[cpX.end].y = yc + radius * Math.sin(cpX.angle + ha);
								} else if (direction < 0) {
									var j4 = (ic3 + 1) % lp.nconnection;
									var cpA = lp.connections[ic3],
										cpB = lp.connections[j4];
									var acM = (cpA.angle + cpB.angle) / 2;
									if (cpA.angle > cpB.angle) acM -= PI;
									var lnx = Math.sin(acM),
										lny = -Math.cos(acM);
									var daX = ((cpB.angle - cpA.angle) + 2 * PI) % (2 * PI);
									var rl = cpA.extruded ? (daX <= PI / 2 ? 2 : 1.5) : 1;
									bases[cpA.end].x = bases[cpB.start].x + rl * lnx;
									bases[cpA.end].y = bases[cpB.start].y + rl * lny;
									bases[cpA.start].x = bases[cpA.end].x + cpA.yrad;
									bases[cpA.start].y = bases[cpA.end].y - cpA.xrad;
								} else {
									var j5 = ic3 - 1 < 0 ? lp.nconnection - 1 : ic3 - 1;
									var cpC = lp.connections[j5],
										cpD = lp.connections[ic3];
									var acN = (cpC.angle + cpD.angle) / 2;
									if (cpC.angle > cpD.angle) acN -= PI;
									var lnx2 = -Math.sin(acN),
										lny2 = Math.cos(acN);
									var daY = ((cpD.angle - cpC.angle) + 2 * PI) % (2 * PI);
									var rl2 = cpC.extruded ? (daY <= PI / 2 ? 2 : 1.5) : 1;
									bases[cpD.start].x = bases[cpC.end].x + rl2 * lnx2;
									bases[cpD.start].y = bases[cpC.end].y + rl2 * lny2;
									bases[cpD.end].x = bases[cpD.start].x - cpD.yrad;
									bases[cpD.end].y = bases[cpD.start].y + cpD.xrad;
								}
							}
						}
						if (direction < 0) {
							if (icdown === icend) icdown = -1;
							else if (icdown >= 0) {
								if (++icdown >= lp.nconnection) icdown = 0;
							}
							direction = 1;
						} else {
							if (icup === icstart) icup = -1;
							else if (icup >= 0) {
								if (--icup < 0) icup = lp.nconnection - 1;
							}
							direction = -1;
						}
						done = (icup === -1 && icdown === -1);
					} // End while placing this block
					var icnext = (icend + 1) % lp.nconnection;
					if (icend !== icstart && !(icstart === icstart1 && icnext === icstart1)) {
						var cpSt = lp.connections[icstart],
							cpEn = lp.connections[icend];
						var dx5 = bases[cpEn.end].x - bases[cpSt.start].x;
						var dy5 = bases[cpEn.end].y - bases[cpSt.start].y;
						var midxB = bases[cpSt.start].x + dx5 / 2,
							midyB = bases[cpSt.start].y + dy5 / 2;
						var rrB = Math.sqrt(dx5 * dx5 + dy5 * dy5) || 1e-9;
						var mxB = dx5 / rrB,
							myB = dy5 / rrB;
						var vxB = (xc - midxB) / rrB,
							vyB = (yc - midyB) / rrB;
						var dotmv = vxB * mxB + vyB * myB;
						var nrxB = dotmv * mxB - vxB,
							nryB = dotmv * myB - vyB;
						rrB = Math.sqrt(nrxB * nrxB + nryB * nryB) || 1e-9;
						nrxB /= rrB;
						nryB /= rrB;
						var acS = Math.atan2(bases[cpSt.start].y - yc, bases[cpSt.start].x - xc);
						if (acS < 0) acS += 2 * PI;
						var acE = Math.atan2(bases[cpEn.end].y - yc, bases[cpEn.end].x - xc);
						if (acE < 0) acE += 2 * PI;
						if (acE < acS) acE += 2 * PI;
						var signB = (acE - acS > PI) ? -1 : 1;
						var nmidxB = xc + signB * radius * nrxB;
						var nmidyB = yc + signB * radius * nryB;
						if (rooted) {
							xc -= nmidxB - midxB;
							yc -= nmidyB - midyB;
						} else {
							for (var icM = icstart;;) {
								var cpM = lp.connections[icM];
								bases[cpM.start].x += nmidxB - midxB;
								bases[cpM.start].y += nmidyB - midyB;
								bases[cpM.end].x += nmidxB - midxB;
								bases[cpM.end].y += nmidyB - midyB;
								if (icM === icend) break;
								if (++icM >= lp.nconnection) icM = 0;
							}
						}
					}
					icstart = icnext;
					done_all = (icstart === icstart1);
				} // End while (!done_all)
				if (globalRestart) break;
				// Fill unpaired bases between connections
				for (var ic4 = 0; ic4 < lp.nconnection && !globalRestart; ic4++) {
					var cpF = lp.connections[ic4];
					var j6 = (ic4 + 1) % lp.nconnection;
					var cpNF = lp.connections[j6];
					var dxF = bases[cpF.end].x - xc,
						dyF = bases[cpF.end].y - yc;
					var rcF = Math.sqrt(dxF * dxF + dyF * dyF);
					var acF = Math.atan2(dyF, dxF);
					if (acF < 0) acF += 2 * PI;
					var dxNF = bases[cpNF.start].x - xc,
						dyNF = bases[cpNF.start].y - yc;
					var rcNF = Math.sqrt(dxNF * dxNF + dyNF * dyNF);
					var acNF = Math.atan2(dyNF, dxNF);
					if (acNF < 0) acNF += 2 * PI;
					if (acNF < acF) acNF += 2 * PI;
					var danF = acNF - acF;
					var dcpF = ((cpNF.angle - cpF.angle) + 2 * PI) % (2 * PI);
					if (Math.abs(danF - dcpF) > PI) {
						if (cpF.extruded) {
							// Warning: crossed regions, skip
						} else if ((cpNF.start - cpF.end) !== 1) {
							cpF.extruded = true;
							globalRestart = true;
							break;
						}
					}
					if (!globalRestart) {
						if (cpF.extruded) {
							constructExtrudedSegment(cpF, cpNF);
						} else {
							var numF = cpNF.start - cpF.end;
							if (numF < 0) numF += n + 1;
							var angStepF = numF > 0 ? danF / numF : 0;
							for (var ji = 1; ji < numF; ji++) {
								var idxF = cpF.end + ji;
								if (idxF > n) idxF -= n + 1;
								var aF = acF + ji * angStepF;
								var rrF = rcF + (rcNF - rcF) * (aF - acF) / danF;
								bases[idxF].x = xc + rrF * Math.cos(aF);
								bases[idxF].y = yc + rrF * Math.sin(aF);
							}
						}
					}
				}
			} while (globalRestart);
			// Compute loop centroid and assign as loopCenter for bases in this loop
			var sx = 0,
				sy = 0,
				nm = 0;
			for (var ic5 = 0; ic5 < lp.nconnection; ic5++) {
				var cpL = lp.connections[ic5];
				var j7 = (ic5 + 1) % lp.nconnection;
				var cpNL = lp.connections[j7];
				nm += 2;
				sx += bases[cpL.start].x + bases[cpL.end].x;
				sy += bases[cpL.start].y + bases[cpL.end].y;
				bases[cpL.start].loopCenter = lp;
				bases[cpL.end].loopCenter = lp;
				if (!cpL.extruded) {
					for (var j8 = cpL.end + 1; j8 !== cpNL.start;) {
						if (j8 > n) j8 -= n + 1;
						nm++;
						sx += bases[j8].x;
						sy += bases[j8].y;
						bases[j8].loopCenter = lp;
						if (++j8 > n) j8 -= n + 1;
						if (j8 === cpNL.start) break;
					}
				}
			}
			lp.x = sx / nm;
			lp.y = sy / nm;
			// Recurse into sub-loops
			for (var ic6 = 0; ic6 < lp.nconnection; ic6++) {
				if (ic6 !== icroot) {
					var cpR = lp.connections[ic6];
					generateRegion(cpR);
					traverseLoop(cpR.loop, cpR);
				}
			}
		} // End traverseLoop
		traverseLoop(root, null);
		// Convert to viewer coordinate format
		var coords = Array.from({
			length: n
		}, function() {
			return {
				x: 0,
				y: 0
			};
		});
		var centers = Array.from({
			length: n
		}, function() {
			return {
				x: 0,
				y: 0
			};
		});
		for (var i = 0; i < n; i++) {
			coords[i] = {
				x: bases[i + 1].x * SCALE,
				y: bases[i + 1].y * SCALE
			};
		}
		// Centers: loop centroid for paired bases (used as rotation pivot)
		for (var i = 0; i < n; i++) {
			var lc = bases[i + 1].loopCenter;
			if (lc) {
				centers[i] = {
					x: lc.x * SCALE,
					y: lc.y * SCALE
				};
			} else if (pairs[i] !== -1) {
				var j = pairs[i];
				centers[i] = {
					x: (coords[i].x + coords[j].x) / 2,
					y: (coords[i].y + coords[j].y) / 2
				};
			} else {
				centers[i] = {
					x: coords[i].x,
					y: coords[i].y
				};
			}
		}
		return {
			coords: coords,
			centers: centers,
			pairs: pairs,
			n: n
		};
	}
	// Helix tree
	function buildHelixTree(pairs, n, centers) {
		const visited = new Uint8Array(n);
		const helices = [];

		function outerHelix(a, b) {
			let i = a,
				j = b;
			while (i > 0 && j < n - 1 && pairs[i - 1] === j + 1) {
				i--;
				j++;
			}
			return {
				i,
				j
			};
		}

		function getMultiLoop(hi, hj) {
			let minH = hi - 1,
				maxH = hj + 1,
				over = false;
			while (!over) {
				if (minH < 0) {
					over = true;
					minH = 0;
				} else if (pairs[minH] === -1) {
					minH--;
				} else if (pairs[minH] < minH) {
					minH = pairs[minH] - 1;
				} else {
					over = true;
				}
			}
			over = false;
			while (!over) {
				if (maxH > n - 1) {
					over = true;
					maxH = n - 1;
				} else if (pairs[maxH] === -1) {
					maxH++;
				} else if (pairs[maxH] > maxH) {
					maxH = pairs[maxH] + 1;
				} else {
					over = true;
				}
			}
			return {
				x: minH,
				y: maxH
			};
		}

		function getPreviousUnpaired(hj) {
			const r = [];
			let i = hj + 1;
			while (i < n && pairs[i] === -1) {
				r.push(i);
				i++;
			}
			return r;
		}

		function getNextUnpaired(hi) {
			const r = [];
			let i = hi - 1;
			while (i >= 0 && pairs[i] === -1) {
				r.push(i);
				i--;
			}
			return r;
		}
		for (let a = 0; a < n; a++) {
			const b = pairs[a];
			if (b > a && !visited[a]) {
				const {
					i,
					j
				} = outerHelix(a, b);
				if (!visited[i]) {
					let ii = i,
						jj = j;
					while (ii <= jj && pairs[ii] === jj) {
						visited[ii] = visited[jj] = 1;
						ii++;
						jj--;
					}
					helices.push({
						i,
						j,
						loopCenter: {
							...centers[i]
						},
						ml: getMultiLoop(i, j),
						prevUnpaired: getPreviousUnpaired(j),
						nextUnpaired: getNextUnpaired(i),
					});
				}
			}
		}
		return helices;
	}
	// distributeUnpaired / computeNewAngles (port of VARNA's RNA.java)
	function getPoint(angleLine, angleBulge, cx, cy, VNx, VNy, radius, addedRadius, dirBulge) {
		return {
			x: cx + radius * Math.cos(angleLine) + dirBulge * addedRadius * Math.sin(angleBulge) * VNx,
			y: cy + radius * Math.sin(angleLine) + dirBulge * addedRadius * Math.sin(angleBulge) * VNy,
		};
	}

	function computeEllipseRadius(b, pobj) {
		let a = b,
			aL = a,
			aU = Infinity;

		function perim(a) {
			const h = (a - b) * (a - b) / ((a + b) * (a + b));
			return Math.PI * (a + b) * (1 + h / 4 + h * h / 64 + h * h * h / 256 + 25 * h * h * h * h / 16384) / 2;
		}
		let p = perim(a),
			aold = a + 1;
		while (Math.abs(p - pobj) > 1e-3 && aold !== a) {
			aold = a;
			if (p < pobj) {
				aL = a;
				a = aU === Infinity ? a * 2 : (a + aU) / 2;
			} else {
				aU = a;
				a = (a + aL) / 2;
			}
			p = perim(a);
		}
		return a;
	}

	function computeNewAngles(numPoints, cx, cy, VNx, VNy, angle, angleBase, radius, addedRadius) {
		if (numPoints === 0) return [];
		const dirBulge = angle < 0 ? -1 : 1;
		let dtarget = 2 * BASE_RADIUS;
		let prevP = {
			x: cx + radius * Math.cos(angleBase),
			y: cy + radius * Math.sin(angleBase)
		};
		let factors = [],
			fact = 0;
		for (let i = 0; i < numPoints; i++) {
			let lb = fact,
				ub = 1.0;
			let currP = getPoint(angleBase + angle * fact, Math.PI * fact, cx, cy, VNx, VNy, radius, addedRadius, dirBulge);
			let iter = 0;
			while (Math.abs(Math.hypot(currP.x - prevP.x, currP.y - prevP.y) - dtarget) > 0.01 && iter < 100) {
				const d = Math.hypot(currP.x - prevP.x, currP.y - prevP.y);
				if (d > dtarget) {
					ub = fact;
					fact = (fact + lb) / 2;
				} else {
					lb = fact;
					fact = (fact + ub) / 2;
				}
				currP = getPoint(angleBase + angle * fact, Math.PI * fact, cx, cy, VNx, VNy, radius, addedRadius, dirBulge);
				iter++;
			}
			factors.push(fact);
			prevP = currP;
		}
		const rescale = 1.0 / (factors[factors.length - 1] + factors[0]);
		factors = factors.map(f => f * rescale);
		if (addedRadius > 0) {
			prevP = getPoint(angleBase, 0, cx, cy, VNx, VNy, radius, addedRadius, dirBulge);
			let totDist = 0;
			for (const f of factors) {
				const p = getPoint(angleBase + angle * f, Math.PI * f, cx, cy, VNx, VNy, radius, addedRadius, dirBulge);
				totDist += Math.hypot(p.x - prevP.x, p.y - prevP.y);
				prevP = p;
			}
			const pEnd = getPoint(angleBase + angle, Math.PI, cx, cy, VNx, VNy, radius, addedRadius, dirBulge);
			totDist += Math.hypot(pEnd.x - prevP.x, pEnd.y - prevP.y);
			dtarget = totDist / (numPoints + 1);
			fact = 0;
			factors = [];
			prevP = {
				x: cx + radius * Math.cos(angleBase),
				y: cy + radius * Math.sin(angleBase)
			};
			for (let i = 0; i < numPoints; i++) {
				let lb = fact,
					ub = 1.5;
				let currP = getPoint(angleBase + angle * fact, Math.PI * fact, cx, cy, VNx, VNy, radius, addedRadius, dirBulge);
				let iter = 0;
				while (Math.abs(Math.hypot(currP.x - prevP.x, currP.y - prevP.y) - dtarget) > 0.01 && iter < 100) {
					const d = Math.hypot(currP.x - prevP.x, currP.y - prevP.y);
					if (d > dtarget) {
						ub = fact;
						fact = (fact + lb) / 2;
					} else {
						lb = fact;
						fact = (fact + ub) / 2;
					}
					currP = getPoint(angleBase + angle * fact, Math.PI * fact, cx, cy, VNx, VNy, radius, addedRadius, dirBulge);
					iter++;
				}
				factors.push(fact);
				prevP = currP;
			}
			const r2 = 1.0 / (factors[factors.length - 1] + factors[0]);
			factors = factors.map(f => f * r2);
		}
		return factors.map(f => getPoint(angleBase + angle * f, Math.PI * f, cx, cy, VNx, VNy, radius, addedRadius, dirBulge));
	}

	function distributeUnpaired(radius, angle, pHel, base, cx, cy, bases, coords) {
		if (bases.length === 0) return;
		const mydist = Math.abs(radius * angle / (bases.length + 1));
		let addedRadius = 0;
		const PA = {
			x: cx + radius * Math.cos(base + pHel),
			y: cy + radius * Math.sin(base + pHel)
		};
		const PB = {
			x: cx + radius * Math.cos(base + pHel + angle),
			y: cy + radius * Math.sin(base + pHel + angle)
		};
		const dist = Math.hypot(PB.x - PA.x, PB.y - PA.y);
		const VNx = (PB.y - PA.y) / dist,
			VNy = (-PB.x + PA.x) / dist;
		if (mydist < 2 * BASE_RADIUS) {
			addedRadius = Math.min(1.0, (2 * BASE_RADIUS - mydist) / 4) * computeEllipseRadius(mydist, 2.29 * (bases.length + 1) * BASE_RADIUS - mydist);
		}
		const positions = computeNewAngles(bases.length, cx, cy, VNx, VNy, angle, base + pHel, radius, addedRadius);
		for (let i = 0; i < bases.length; i++) {
			coords[bases[i]].x = positions[i].x;
			coords[bases[i]].y = positions[i].y;
		}
	}
	// Helix rotation (port of VARNA's UIRotateHelixAtom + rotateEverything)
	function testDirectionality(mlx, mly, hi, coords) {
		const pi = coords[mlx],
			pj = coords[mly],
			pk = coords[hi];
		return (pj.x - pi.x) * (pk.y - pj.y) - (pj.y - pi.y) * (pk.x - pj.x) < 0;
	}

	function fixUnpairedPositions(isDirect, angleRightPartner, angleLimitLeft, angleLimitRight, angleLeftPartner, radius, base, cx, cy, prevBases, nextBases, coords) {
		if (isDirect) {
			const anglePrev = normalizeAngle(angleLimitLeft - angleRightPartner);
			const angleNext = normalizeAngle(angleLeftPartner - angleLimitRight);
			distributeUnpaired(radius, anglePrev, angleRightPartner, base, cx, cy, prevBases, coords);
			distributeUnpaired(radius, -angleNext, angleLeftPartner, base, cx, cy, nextBases, coords);
		} else {
			const anglePrev = normalizeAngle(angleLeftPartner - angleLimitRight);
			const angleNext = normalizeAngle(angleLimitLeft - angleRightPartner);
			distributeUnpaired(radius, -anglePrev, angleLeftPartner, base, cx, cy, prevBases, coords);
			distributeUnpaired(radius, angleNext, angleRightPartner, base, cx, cy, nextBases, coords);
		}
	}

	function rotateHelixCoords(hi, hj, cx, cy, angle, coords) {
		for (let k = hi; k <= hj; k++) {
			const p = rotatePoint(cx, cy, coords[k].x, coords[k].y, angle);
			coords[k].x = p.x;
			coords[k].y = p.y;
		}
	}

	function applyHelixRotation(helix, dragAngle, startAngle, snapCoords, pairs, n, overrideCx, overrideCy) {
		const coords = snapCoords;
		const {
			i: hi,
			j: hj,
			ml,
			loopCenter: center
		} = helix;
		const cx = overrideCx !== undefined ? overrideCx : center.x,
			cy = overrideCy !== undefined ? overrideCy : center.y;
		let prevIndex = hi,
			nextIndex = hj;
		let k = ml.x;
		while (k <= ml.y) {
			const jj = pairs[k];
			if (jj !== -1 && k < hi) prevIndex = k;
			if (jj !== -1 && k > hj && nextIndex === hj) nextIndex = k;
			if (jj > k && jj < ml.y) k = pairs[k];
			else k++;
		}
		const isDirect = testDirectionality(ml.x, ml.y, hi, coords);
		let limitLoopLeft, limitLoopRight, limitLeft, limitRight, helixStart, helixStop;
		if (isDirect) {
			limitLoopLeft = coords[ml.y];
			limitLoopRight = coords[ml.x];
			limitLeft = coords[prevIndex];
			limitRight = coords[nextIndex];
			helixStart = coords[hi];
			helixStop = coords[hj];
		} else {
			limitLoopLeft = coords[ml.x];
			limitLoopRight = coords[ml.y];
			limitLeft = coords[nextIndex];
			limitRight = coords[prevIndex];
			helixStart = coords[hj];
			helixStop = coords[hi];
		}
		const base = (computeAngle(cx, cy, limitLoopRight.x, limitLoopRight.y) + computeAngle(cx, cy, limitLoopLeft.x, limitLoopLeft.y)) / 2;
		const pLimR = computeAngle(cx, cy, limitLeft.x, limitLeft.y) - base;
		let pHelR = computeAngle(cx, cy, helixStart.x, helixStart.y) - base;
		let pHelL = computeAngle(cx, cy, helixStop.x, helixStop.y) - base;
		const pLimL = computeAngle(cx, cy, limitRight.x, limitRight.y) - base;
		let pNew = dragAngle - base;
		let pOld = startAngle - base;
		// Normalize chain: pLimR < pHelR < pOld,pNew < pHelL < pLimL
		let pLimR2 = pLimR;
		while (pLimR2 < 0) pLimR2 += 2 * Math.PI;
		while (pHelR < pLimR2) pHelR += 2 * Math.PI;
		while (pNew < pHelR) pNew += 2 * Math.PI;
		while (pOld < pHelR) pOld += 2 * Math.PI;
		while (pHelL < pOld) pHelL += 2 * Math.PI;
		let pLimL2 = pLimL;
		while (pLimL2 < pHelL) pLimL2 += 2 * Math.PI;
		// _hasRN / _hasLN used only to guard fixUnpairedPositions below
		const _hasRN = prevIndex !== hi;
		const _hasLN = nextIndex !== hj;
		// Restore original VARNA [0, 2 pi) clamping, the signed delta breaks the
		// while/if guards and lets helices rotate past neighbours.
		const minDelta = normalizeAngle(pLimR2 - pHelR + 0.25);
		let maxDelta = normalizeAngle(pLimL2 - pHelL - 0.25);
		while (maxDelta < minDelta) maxDelta += 2 * Math.PI;
		let delta = normalizeAngle(pNew - pOld);
		while (delta < minDelta) delta += 2 * Math.PI;
		if (delta > maxDelta) {
			const distMax = delta - maxDelta;
			const distMin = minDelta - (delta - 2 * Math.PI);
			delta = distMin < distMax ? minDelta : maxDelta;
		}
		const corrected = correctHysteresis(delta + base + (pHelR + pHelL) / 2);
		delta = corrected - (base + (pHelR + pHelL) / 2);
		if (delta > Math.PI) delta -= 2 * Math.PI;
		rotateHelixCoords(hi, hj, cx, cy, delta, coords);
		// VARNA's rotateEverything swaps assignment based on isDirect:
		//   isDirect:  pHelR = angle(h.y=hj),  pHelL = angle(h.x=hi)
		//   !isDirect: pHelR = angle(h.x=hi),  pHelL = angle(h.y=hj)
		// radius is always distance to h.x = coords[hi].
		const aHi = computeAngle(cx, cy, coords[hi].x, coords[hi].y) - base;
		const aHj = computeAngle(cx, cy, coords[hj].x, coords[hj].y) - base;
		const pHelRnew = isDirect ? aHj : aHi;
		const pHelLnew = isDirect ? aHi : aHj;
		const radius = Math.hypot(coords[hi].x - cx, coords[hi].y - cy);
		// Skip fixUnpairedPositions when neither side has a real neighbouring
		// helix: the limit angles collapse to the helix endpoints, and
		// distributeUnpaired would place outer-loop bases on a small-radius
		// circle around the inner loop centre, directly over the inner
		// loop content (the entanglement seen with single-pair helices).
		if (_hasRN || _hasLN) {
			fixUnpairedPositions(isDirect, pHelRnew, pLimL, pLimR, pHelLnew, radius, base, cx, cy, helix.prevUnpaired, helix.nextUnpaired, coords);
		}
		return delta;
	}
	// Color map
	// Normalize whatever the user passed into a canonical {type, stops} object.
	// Supports the legacy two-color API and the new colorMap key.
	function normalizeColorMap(config) {
		if (config.colorMap) {
			const cm = config.colorMap;
			return {
				type: cm.type || 'gradient',
				min: cm.min,
				stops: [...(cm.stops || [])].sort((a, b) => a.value - b.value),
				nanColor: cm.nanColor ?? config.nanColor ?? config.colorMapNaN ?? '#808080',
				title: cm.title ?? null,
				showTitle: cm.showTitle !== false,
			};
		}
		// Legacy: colorMapMin/Max + MinColor/MaxColor
		if (config.colorMapMinColor || config.colorMapMaxColor || config.colorMapMin != null || config.colorMapMax != null) {
			return {
				type: 'gradient',
				stops: [{
					value: config.colorMapMin ?? 0,
					color: config.colorMapMinColor ?? '#4870c8'
				}, {
					value: config.colorMapMax ?? 1,
					color: config.colorMapMaxColor ?? '#bd0530'
				}],
				nanColor: config.nanColor ?? config.colorMapNaN ?? '#808080',
				title: null,
				showTitle: true,
			};
		}
		// No colorMap specified, callers apply SHAPE default when reactivity is present
		return {
			type: 'discrete',
			min: 0,
			stops: [{
				value: 0.3,
				color: '#1f2328'
			}, {
				value: 0.7,
				color: '#f5c518'
			}, {
				value: 1.0,
				color: '#cc0000'
			}, ],
			nanColor: config.nanColor ?? config.colorMapNaN ?? '#808080',
			title: 'Reactivity',
			showTitle: true,
		};
	}
	// Pair-annotation colormap normalizer
	// Accepts either an object { key: color, ... } or an array [{ key, color }, ...]
	// and always returns an array of { key, color } entries (or null).
	function normalizePairAnnotColorMap(cm) {
		if (!cm) return null;
		if (Array.isArray(cm)) return cm.map(e => ({
			key: String(e.key),
			color: e.color
		}));
		return Object.entries(cm).map(([key, color]) => ({
			key,
			color
		}));
	}

	function valueToColor(v, colorMap) {
		if (!colorMap?.stops?.length) return null; // No valid map, then transparent
		// NaN, null, undefined, or out-of-bounds (undefined), then NaN color.
		// This also catches values[i] when i >= values.length (returns undefined).
		if (v == null || (typeof v === 'number' && isNaN(v))) {
			return colorMap.nanColor ?? '#8f8f8f';
		}
		const {
			type = 'gradient', stops
		} = colorMap;
		if (!stops || !stops.length) return '#888888';
		if (stops.length === 1) return stops[0].color;
		const hex = h => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];
		const toH = x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0');
		const lerp = (a, b, t) => '#' + [0, 1, 2].map(i => toH(a[i] + (b[i] - a[i]) * t)).join('');
		if (type === 'discrete') {
			// Each stop's value is the upper bound of its band.
			// Values beyond the last stop get the last stop's color.
			for (const stop of stops) {
				if (v <= stop.value) return stop.color;
			}
			return stops[stops.length - 1].color;
		}
		// Gradient: piecewise linear interpolation between stops
		const first = stops[0],
			last = stops[stops.length - 1];
		if (v <= first.value) return first.color;
		if (v >= last.value) return last.color;
		for (let i = 0; i < stops.length - 1; i++) {
			if (v >= stops[i].value && v <= stops[i + 1].value) {
				const t = (v - stops[i].value) / (stops[i + 1].value - stops[i].value);
				return lerp(hex(stops[i].color), hex(stops[i + 1].color), t);
			}
		}
		return last.color;
	}
	// Given a hex fill color, return a text color (#dark or #light) that
	// guarantees readable contrast, using the WCAG relative-luminance formula.
	function getContrastTextColor(hex) {
		if (!hex || hex[0] !== '#' || hex.length < 7) return null;
		const r = parseInt(hex.slice(1, 3), 16) / 255;
		const g = parseInt(hex.slice(3, 5), 16) / 255;
		const b = parseInt(hex.slice(5, 7), 16) / 255;
		const lin = c => c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
		const L = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
		// Switch at L of about 0.2, white text below, dark text above
		return L > 0.2 ? '#1a1a2e' : '#f0f6ff';
	}
	// Convert user-friendly helixAnnotations [{i, color, opacity}] to internal
	// [{subHelices:[{pos5p,pos3p}], color, opacity}] format.
	// Entries already in internal format (have .subHelices) are passed through unchanged.
	function resolveHelixAnnotations(annotations, pairs, positionLabels = null) {
		const origToRendered = colToRenderedMap(positionLabels);
		return annotations.map(ann => {
			if (ann.subHelices) return ann; // Already internal
			const i = origToRendered.size ? (origToRendered.get(ann.i) ?? ann.i) : ann.i;
			const j = pairs[i];
			if (j === undefined || j < 0) throw new Error(`helixAnnotations: position ${i} is not paired`);
			// Walk outward to find the outermost pair of this helix (i may be the 3' partner)
			let a = Math.min(i, j),
				b = Math.max(i, j);
			while (a > 0 && pairs[a - 1] === b + 1) {
				a--;
				b++;
			}
			// Walk inward collecting all consecutive stacked pairs
			const pos5p = [],
				pos3p = [];
			let ca = a,
				cb = b;
			while (ca <= cb && pairs[ca] === cb) {
				pos5p.push(ca);
				pos3p.push(cb);
				ca++;
				cb--;
			}
			return {
				subHelices: [{
					pos5p,
					pos3p
				}],
				color: ann.color ?? null,
				opacity: ann.opacity ?? null,
			};
		});
	}
	// RFviewJS class
	// Live viewer instances (keyboard shortcuts must only act on the viewer the user is in)
	const _liveViewers = new Set();
	let _viewerSeq = 0;
	const ICON_ALN = '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><line x1="2" y1="4" x2="14" y2="4"/><line x1="2" y1="8" x2="14" y2="8"/><line x1="2" y1="12" x2="14" y2="12"/></svg>';
	// Structure file extensions accepted by the upload picker and by canvas drop
	const _DB_EXTS = ['db', 'dbn', 'dot', 'fa', 'fasta', 'ct', 'rdat', 'sto', 'stk', 'stockholm', 'txt'];
	// Colour-scale editor pane of the settings dialog (type buttons + stops list), shared by the
	// Reactivity and Probability tabs
	const _cmPaneHtml = (pane, nan) => `<div class="rv-settings-pane" data-pane="${pane}">` +
		(nan ? `<div class="rv-setting-row"><span class="rv-setting-label">NaN / missing</span><input type="color" class="rv-set-nan" value="#999999"></div>` : '') +
		`<div class="rv-cm-type"><button class="rv-cm-type-btn rv--active" data-type="gradient">Gradient</button><button class="rv-cm-type-btn" data-type="discrete">Discrete</button></div>` +
		`<div class="rv-stops-list"></div><button class="rv-stop-add">+ Add stop</button></div>`;
	// The two colour scales the editor handles: base reactivities and base-pairing probabilities
	// (edited as percentages)
	const _CM_KINDS = { react: { pane: 'colormap', scale: 1, step: 0.01 }, prob: { pane: 'pairprob', scale: 100, step: 1 } };
	const _DB_EXT_RE = new RegExp(`\\.(${_DB_EXTS.join('|')})$`, 'i');
	// Per-structure toolbar toggles saved/restored when switching structures: [flag, button]
	const _STRUCT_TOGGLES = [
		['_showPairAnnotations', '_chkPAnnot'], ['_showColors', '_chkColors'], ['_showIndices', '_chkIndices'],
		['_showPseudoknots', '_chkPk'], ['_showR3dInsets', '_chkR3dInsets'], ['_showR3dLabels', '_chkR3dLabels'],
		['_showSsEnds', '_chkSsEnds'],
	];
	class RFviewJS {
		constructor(container, config = {}) {
			injectStyles();
			// Apply explicit dimensions to container if requested
			if (config.width) container.style.width = typeof config.width === 'number' ? config.width + 'px' : config.width;
			if (config.height) container.style.height = typeof config.height === 'number' ? config.height + 'px' : config.height;
			this._container = container;
			this._lastConfig = null;
			this._constructorConfig = config; // Preserved for defaults like showIndices
			// UI layout config (fixed at construction time)
			const validPos = ['top', 'bottom', 'left', 'right'];
			this._toolbarPos = validPos.includes(config.toolbarPosition) ? config.toolbarPosition : 'left';
			this._showStatusBar = config.statusBar !== false;
			this._canvasDrop = config.canvasDrop !== false;
			// Layout algorithm: 'radiate' (default) | 'naview'
			this._layoutAlgo = _LAYOUT_ALGOS.includes(config.layout) ? config.layout : 'auto';
			// Toolbar buttons: every key defaults to on, `buttons: false` turns all of them off,
			// `buttons: {key: false}` turns off individual ones. Values are normalised to booleans.
			const BUTTON_KEYS = ['zoomIn', 'zoomOut', 'fit', 'reset', 'save', 'indices', 'colorMap', 'layout', 'alignment',
				'pseudoknots', 'pairAnnotations', 'percCanonical', 'insets', 'labels', 'ssEnds', 'weighting', 'upload', 'rfam',
				'cleanOne', 'cleanAll', 'manualInput', 'toolbarPos', 'autoRefit', 'outline'];
			const b = config.buttons;
			this._btns = {};
			for (const k of BUTTON_KEYS) this._btns[k] = b !== false && !(b && typeof b === 'object' && b[k] === false);
			// Viewer state
			this._vx = 0;
			this._vy = 0;
			this._vscale = 1;
			this._autoRefit = config.autoRefit !== false;
			this._covCanonMode = !!config.showPercCanonical;
			// Outline mode: backbone only, with coloured domains (per structure: s.outlineDomains)
			this._outlineMode = !!config.outlineMode;
			this._outlinePick = null;      // {idx} start base of the domain being picked by clicking
			this._outlineColorIdx = 0;     // Next palette colour for click-made domains
			this._outlineTarget = null;    // Domain the next clicked range joins (null: a new domain)
			this._outlineHistory = [];     // Domains and ranges in the order added, for Undo
			this._panStart = null;
			this._rotState = null;
			this._flipState = null;
			this._showIndices = config.showIndices !== false; // Default true
			this._showColors = config.showColors !== false; // Default true
			this._relaxedSequence = config.relaxedSequence !== false;
			if (config.plotGaps != null) _stoPlotGaps = !!config.plotGaps; // Draw gapped alignment columns (shared setting)
			this._nucColorOn = !!config.nucleotideColors;
			this._nucColors = Object.assign({ A: '#e15759', C: '#4e79a7', G: '#f28e2b', U: '#59a14f' }, typeof config.nucleotideColors === 'object' ? config.nucleotideColors : {});
			this._stretchState = null;
			this._sel = new Set(); // box-selected base indices (Ctrl+drag)
			this._boxStart = null;
			this._selPivot = null; // point the selection is rotated ("bent") around
			this._selHinge = null; // set when that point is a rotation point placed on a link
			this._pivotUser = false; // true once the user has dragged the pivot himself
			this._selRot = null;
			this._selClick = null;
			this._pivotDrag = false;
			this._showClashes = !!config.showOverlaps; // mark the overlapping bases in red, off by default
			this._pngScale = +config.pngScale || 2; // PNG export size, 1 = the SVG's own size
			this._seqViewOn = !!config.sequenceView; // the sequence strip at the bottom, off by default
			this._domainColors = !!config.domainColors; // colour the backbone by domain, off by default
			this._showPairTypes = !!config.showPairTypes; // Leontis-Westhof symbols, off by default
			this._showPairAnnotations = config.showPairAnnotations !== false;
			this._autoTolerance = config.autoLayoutTolerance ?? 0;
			this._extMirror = !!config.extRadiateMirror; // Extended Radiate may mirror helices below the line
			this._radNoMirror = !!config.disableRadiateMirror; // Radiate keeps every helix above the line
			this._id = config.id || null; // Used as SVG export filename
			this._lastPickedAlgo = null;
			this._rna = null;
			// Multi-structure state
			this._structures = []; // Raw structure configs [{label, structure, ...}]
			this._structLayouts = []; // Computed rna objects, one per structure
			this._currentStructIdx = -1;
			this._isAnimating = false;
			this._animFrame = null;
			this._transitionDuration = config.transitionDuration ?? 600;
			this._uid = ++_viewerSeq; // Per-instance suffix for element ids
			this._buildDOM();
			if (config.theme) this._root.classList.add(`rv-theme-${config.theme}`);
			this._bindEvents();
			// Apply default toggle states to buttons if they were built
			if (this._showIndices && this._chkIndices) this._chkIndices.classList.add('rv--active');
			if (this._showColors && this._chkColors) this._chkColors.classList.add('rv--active');
			if (this._showPairAnnotations && this._chkPAnnot) this._chkPAnnot.classList.add('rv--active');
			if (this._outlineMode) {
				this._root.classList.add('rv--outline');
				if (this._chkOutline) this._chkOutline.classList.add('rv--active');
				this._syncOutlineColorInput();
			}
			// Initial button label, for 'auto' shows 'Auto' until _pickLayout runs
			if (this._layoutBtn) {
				const lbl = this._layoutBtn.querySelector('.rv-layout-lbl');
				if (lbl) lbl.textContent = this._layoutAlgo === 'auto' ? 'Auto' : _LAYOUT_NAME[this._layoutAlgo];
				if (this._layoutAlgo === 'naview') this._layoutBtn.classList.add('rv--naview');
				if (this._layoutAlgo === 'extradiate') this._layoutBtn.classList.add('rv--extradiate');
				if (this._layoutAlgo === 'auto') this._layoutBtn.classList.add('rv--auto');
			}
			this.load(config);
		}
		// DOM construction
		_buildDOM() {
			const b = this._btns;
			const pos = this._toolbarPos;
			// Build toolbar content: separators only appear between non-empty groups
			const btnHTML = (cls, extraCls, icon, label) => `<button class="rv-btn${extraCls ? ' '+extraCls : ''} ${cls}" title="${label}">${icon}<span class="rv-btn-label">${label}</span></button>`;
			// Toggle buttons start hidden, they are shown when the loaded structure supports them
			const toggleBtn = (cls, title, icon, label) => `<button class="rv-btn rv-btn-toggle ${cls}" title="${title}" style="display:none">${icon}<span class="rv-btn-label">${label}</span></button>`;
			const letterIcon = ch => `<span style="font-family:monospace;font-weight:700;font-size:14px;width:14px;display:inline-block;text-align:center;line-height:1">${ch}</span>`;
			const ICONS = {
				zoomIn: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="6.5" cy="6.5" r="5"/><path d="M11 11l3 3M4.5 6.5h4M6.5 4.5v4"/></svg>`,
				zoomOut: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="6.5" cy="6.5" r="5"/><path d="M11 11l3 3M4.5 6.5h4"/></svg>`,
				fit: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="2" width="12" height="12" rx="1.5"/><path d="M5 2v3H2M11 2v3h3M5 14v-3H2M11 14v-3h3"/></svg>`,
				reset: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M2 8a6 6 0 1 1 1.4 3.8"/><path d="M2 14V9h5"/></svg>`,
				save: `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="2" y="1" width="12" height="14" rx="1.5"/><path d="M5 1v5h6V1M8 10v4M6 12l2 2 2-2"/></svg>`,
			};
			const ICON_PNG = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="1.5" y="3" width="13" height="10" rx="1.5"/><path d="M1.8 10.5l3.4-3.2 2.6 2.4 2.3-2 4.1 3.6"/><circle cx="5.4" cy="6.1" r="1.1" fill="currentColor" stroke="none"/></svg>`;
			const ICON_LAYOUT = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="4" cy="4" r="2"/><circle cx="12" cy="6.5" r="2"/><circle cx="6.5" cy="12.5" r="2"/><path d="M5.7 5.2l4.6 0.6M5.2 5.9l0.8 4.8"/></svg>`;
			const ICON_INDICES = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M6 2l-2 12M12 2l-2 12M3 6h11M3 10h11"/></svg>`;
			const ICON_COLORMAP = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor"><rect x="2" y="5" width="3.2" height="6" rx="1" opacity=".28"/><rect x="6.4" y="5" width="3.2" height="6" rx="1" opacity=".6"/><rect x="10.8" y="5" width="3.2" height="6" rx="1" opacity=".92"/></svg>`;
			// NAView icon: two concentric arcs with spokes, suggests a radial layout
			const ICON_PK = '<span style="font-family:monospace;font-weight:700;font-size:13px;letter-spacing:-0.5px;line-height:1">PK</span>';
			const ICON_PAIR_ANNOT = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><rect x="1.5" y="4.5" width="13" height="7" rx="2.5"/><circle cx="5" cy="8" r="1.6" fill="currentColor" stroke="none"/><circle cx="11" cy="8" r="1.6" fill="currentColor" stroke="none"/><line x1="6.8" y1="8" x2="9.2" y2="8"/></svg>`;
			const ICON_MANUAL = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="4" width="12" height="9" rx="1.5"/><line x1="5" y1="8" x2="5" y2="8.01"/><line x1="8" y1="8" x2="8" y2="8.01"/><line x1="11" y1="8" x2="11" y2="8.01"/><line x1="5" y1="11" x2="5" y2="11.01"/><line x1="8" y1="11" x2="11" y2="11.01"/><path d="M6 4V3a2 2 0 014 0v1"/></svg>`;
			const ICON_WEIGHT = `<svg width="14" height="14" viewBox="0 0 16 16" xmlns="http://www.w3.org/2000/svg"><circle cx="8" cy="3.4" r="2.1" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5.4 6.6h5.2l3.1 8.1H2.3z" fill="currentColor" stroke="currentColor" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
			const ICON_OUTLINE = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12.5C4 12.5 4 3.5 6.5 3.5S8 12.5 10.5 12.5 12 3.5 14 3.5"/></svg>`;
			const ICON_UPLOAD = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4,9 8,4 12,9"/><line x1="8" y1="4" x2="8" y2="13"/><line x1="2" y1="14" x2="14" y2="14"/></svg>`;
			const ICON_CLEAN_ONE = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="3" x2="13" y2="13"/><line x1="13" y1="3" x2="3" y2="13"/></svg>`;
			const ICON_CLEAN_ALL = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><polyline points="3,4 13,4"/><path d="M5 4V3a1 1 0 011-1h4a1 1 0 011 1v1"/><path d="M6 7v5M10 7v5"/><path d="M4 4l.8 8.5a1 1 0 001 .9h4.4a1 1 0 001-.9L12 4"/></svg>`;
			const ICON_SETTINGS = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="8" cy="8" r="2.4"/><path d="M8 1.5v1.2M8 13.3v1.2M1.5 8h1.2M13.3 8h1.2M3.6 3.6l.85.85M11.55 11.55l.85.85M12.4 3.6l-.85.85M4.45 11.55l-.85.85"/></svg>`;
			const ICON_ABOUT = `<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"><circle cx="8" cy="8" r="6.5"/><line x1="8" y1="7.5" x2="8" y2="11.5"/><circle cx="8" cy="4.8" r="0.6" fill="currentColor" stroke="none"/></svg>`;
			// Two-state icon: horizontal bar (top) and vertical bar (left)
			const ICON_TOOLBAR_POS = `<svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor" stroke="none"><rect x="2" y="2" width="12" height="3" rx="1"/><rect x="2" y="7" width="3" height="7" rx="1"/><rect x="7" y="7" width="7" height="7" rx="1" opacity=".35"/></svg>`;
			const groups = [
				[b.upload || b.rfam || b.cleanOne || b.cleanAll || b.manualInput, [
					b.manualInput ? btnHTML('rv-btn-manual', '', ICON_MANUAL, 'Manually enter sequence & structure') : '',
					b.upload ? btnHTML('rv-btn-upload', '', ICON_UPLOAD, 'Load structure/reactivity/annotation') : '',
					b.rfam ? btnHTML('rv-btn-rfam', '', '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><polyline points="4,7 8,12 12,7"/><line x1="8" y1="12" x2="8" y2="3"/><line x1="2" y1="14" x2="14" y2="14"/></svg>', 'Fetch alignment from Rfam') : '',
					b.cleanOne ? btnHTML('rv-btn-clean-one', '', ICON_CLEAN_ONE, 'Clear this structure') : '',
					b.cleanAll ? btnHTML('rv-btn-clean', '', ICON_CLEAN_ALL, 'Clear all structures') : '',
				].join('')],
				[b.zoomIn || b.zoomOut, [
					b.zoomIn ? btnHTML('rv-zoom-in', '', ICONS.zoomIn, 'Zoom In') : '',
					b.zoomOut ? btnHTML('rv-zoom-out', '', ICONS.zoomOut, 'Zoom Out') : '',
					(b.zoomIn || b.zoomOut) ? `<span class="rv-zoom-lbl">100%</span>` : '',
				].join('')],
				[b.fit || b.reset, [
					b.fit ? btnHTML('rv-fit', '', ICONS.fit, 'Fit to canvas') : '',
					b.reset ? btnHTML('rv-reset', '', ICONS.reset, 'Reset layout') : '',
					b.autoRefit ? `<button class="rv-btn rv-btn-toggle rv-chk-autofit${this._autoRefit ? ' rv--active' : ''}" title="Auto-refit on helix move"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="2" width="12" height="12" rx="1.5"/><path d="M5.5 12L8 5l2.5 7M6.4 9.5h3.2"/></svg><span class="rv-btn-label">Auto-refit</span></button>` : '',
				].join('')],
				[b.save, b.save ? btnHTML('rv-save', 'rv-btn-primary', ICONS.save, 'Save SVG') +
					btnHTML('rv-save-png', '', ICON_PNG, 'Save PNG') +
					btnHTML('rv-save-layout', '', ICON_LAYOUT, 'Save this layout (positions, rotation points, domains)') : ''],
				[b.indices || b.colorMap || b.pairAnnotations || b.pseudoknots || b.insets || b.labels || b.ssEnds || b.weighting || b.outline, [
					b.indices ? `<button class="rv-btn rv-btn-toggle rv-chk-indices" title="Indices">${ICON_INDICES}<span class="rv-btn-label">Indices</span></button>` : '',
					b.colorMap ? `<button class="rv-btn rv-btn-toggle rv-chk-colors" title="Reactivity" style="display:none"><svg width="14" height="14" viewBox="0 0 14 14" fill="currentColor" xmlns="http://www.w3.org/2000/svg"><rect x="1" y="7" width="3" height="6" rx="0.5"/><rect x="5.5" y="4" width="3" height="9" rx="0.5"/><rect x="10" y="1" width="3" height="12" rx="0.5"/></svg><span class="rv-btn-label">Reactivity</span></button>` : '',
					b.pairAnnotations ? `<button class="rv-btn rv-btn-toggle rv-chk-pannot" title="Base-pair/helix annotations" style="display:none"><svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" xmlns="http://www.w3.org/2000/svg"><line x1="3" y1="1" x2="3" y2="13"/><line x1="11" y1="1" x2="11" y2="13"/><line x1="3" y1="3.5" x2="11" y2="3.5"/><line x1="3" y1="7" x2="11" y2="7"/><line x1="3" y1="10.5" x2="11" y2="10.5"/></svg><span class="rv-btn-label">Base-pair/helix annotations</span></button>` : '',
					b.pairAnnotations && b.percCanonical ? `<button class="rv-btn rv-btn-toggle rv-chk-cov-canon" title="Color by % canonical pairs" style="display:none"><svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="5.5" cy="5.5" r="1.5"/><circle cx="10.5" cy="10.5" r="1.5"/><line x1="11" y1="4" x2="5" y2="12"/></svg><span class="rv-btn-label">% Canonical pairs</span></button>` : '',
					b.pseudoknots ? `<button class="rv-btn rv-btn-toggle rv-chk-pk" title="Pseudoknots" style="display:none">${ICON_PK}<span class="rv-btn-label">Pseudoknots</span></button>` : '',
					b.insets ? toggleBtn('rv-chk-r3d-insets', 'Inset panels', letterIcon('I'), 'Insets') : '',
					b.labels ? toggleBtn('rv-chk-r3d-labels', 'Annotation labels', letterIcon('L'), 'Labels') : '',
					b.ssEnds ? toggleBtn('rv-chk-ssends', 'Show/hide single-stranded 5&prime;/3&prime; ends', '<span style="font-family:monospace;font-weight:700;font-size:13px;letter-spacing:-0.5px;line-height:1">SS</span>', 'SS ends') : '',
					b.weighting ? toggleBtn('rv-chk-weight rv--active', 'Sequence weighting', ICON_WEIGHT, 'Weighting') : '',
					b.outline ? `<button class="rv-btn rv-btn-toggle rv-chk-outline" title="Outline mode: backbone only, colour domains along it" style="display:none">${ICON_OUTLINE}<span class="rv-btn-label">Outline</span></button>` : '',
				].join('')],
				// Layout algorithm toggle: letter shows the target layout (N = go to NAView, R = go to Radiate)
				[b.layout || b.alignment, [b.layout ? `<button class="rv-btn rv-btn-toggle rv-btn-layout" title="Switch to ${_LAYOUT_NAME[_LAYOUT_NEXT[this._layoutAlgo] || 'extradiate']} layout"><span class="rv-layout-letter" style="font-family:monospace;font-weight:700;font-size:14px;width:14px;display:inline-block;text-align:center;line-height:1">${_LAYOUT_LETTER[_LAYOUT_NEXT[this._layoutAlgo] || 'extradiate']}</span><span class="rv-btn-label rv-layout-lbl">${_LAYOUT_NAME[_LAYOUT_NEXT[this._layoutAlgo] || 'extradiate']}</span></button>` : '', b.alignment ? toggleBtn('rv-btn-aln', 'Alignment view', ICON_ALN, 'Alignment view') : '', ].join('')],
				[b.toolbarPos, b.toolbarPos ? btnHTML('rv-btn-toolbar-pos', '', ICON_TOOLBAR_POS, this._toolbarPos === 'left' ? 'Move toolbar to top' : 'Move toolbar to left') : ''],
			];
			const sep = '<span class="rv-tsep"></span>';
			const toolbarContent = groups.filter(([visible]) => visible).map(([, html]) => html).join(sep);
			// Settings and About are always present regardless of buttons config
			const alwaysButtons = sep + btnHTML('rv-btn-settings', '', ICON_SETTINGS, 'Settings') + btnHTML('rv-btn-about', '', ICON_ABOUT, 'About');
			const root = document.createElement('div');
			root.className = 'rv' + (pos !== 'top' ? ` rv--toolbar-${pos}` : '');
			root.innerHTML = `
        <div class="rv-toolbar">
          ${toolbarContent}${alwaysButtons}
        </div>
        <div class="rv-canvas">
          <div class="rv-aln-view"></div>
          <div class="rv-seqview"></div>
          <svg class="rv-svg" xmlns="http://www.w3.org/2000/svg">
            <g class="rv-rot-ring">
              <circle class="rv-rot-circ" cx="0" cy="0" r="50"/>
              <line   class="rv-rot-line" x1="0" y1="0" x2="50" y2="0"/>
            </g>
            <g class="rv-scene"></g>
            <g class="rv-sel-ui"></g>
          </svg>
          <div class="rv-loading"><div class="rv-loading-spinner"></div><div class="rv-loading-msg"></div></div>
          <div class="rv-error"></div>
          <div class="rv-error-dialog">
            <div class="rv-error-dialog-hdr rv-drag-handle">
              <h3><span style="color:var(--rv-error,#cf222e);margin-right:6px">&#x2715;</span>Error</h3>
              <button class="rv-error-dialog-x rv-upload-x" title="Close">&#x2715;</button>
            </div>
            <div class="rv-error-dialog-body"></div>
            <div class="rv-error-dialog-foot">
              <button class="rv-upload-btn rv-upload-btn-load rv-error-dialog-ok">OK</button>
            </div>
          </div>
          <div class="rv-struct-wrap"><button class="rv-struct-arrow rv-struct-arrow-l" aria-label="Previous">&#8249;</button><div class="rv-struct-bar"></div><button class="rv-struct-arrow rv-struct-arrow-r" aria-label="Next">&#8250;</button></div>
          <div class="rv-tooltip"></div>
          <div class="rv-manual-panel">
            <div class="rv-upload-hdr rv-drag-handle">
              <h3>Manually enter sequence &amp; structure</h3>
              <button class="rv-manual-x rv-upload-x" title="Close">&#x2715;</button>
            </div>
            <div class="rv-upload-section">
              <div class="rv-upload-lbl">Sequence <span>(optional)</span></div>
              <textarea class="rv-manual-seq" spellcheck="false" rows="3"
                style="width:100%;box-sizing:border-box;resize:vertical;font-family:monospace;font-size:12px;padding:6px 8px;border:1px solid var(--rv-border,#d0d7de);border-radius:6px;background:var(--rv-bg,#fff);color:var(--rv-text,#1f2328);outline:none;margin-top:4px;display:block"></textarea>
            </div>
            <div class="rv-upload-section">
              <div class="rv-upload-lbl">Structure <span>[dot-bracket] (mandatory)</span></div>
              <textarea class="rv-manual-struct" spellcheck="false" rows="3"
                style="width:100%;box-sizing:border-box;resize:vertical;font-family:monospace;font-size:12px;padding:6px 8px;border:1px solid var(--rv-border,#d0d7de);border-radius:6px;background:var(--rv-bg,#fff);color:var(--rv-text,#1f2328);outline:none;margin-top:4px;display:block"></textarea>
            </div>
            <div class="rv-upload-section">
              <div class="rv-upload-lbl">Name <span>(optional)</span></div>
              <input class="rv-manual-name" type="text" placeholder="Structure name"
                style="width:100%;box-sizing:border-box;font-family:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--rv-border,#d0d7de);border-radius:6px;background:var(--rv-bg,#fff);color:var(--rv-text,#1f2328);outline:none;display:block;margin-top:4px">
            </div>
            <div class="rv-manual-status rv-upload-status"></div>
            <div class="rv-upload-actions">
              <button class="rv-upload-btn rv-upload-btn-cancel rv-manual-cancel">Cancel</button>
              <button class="rv-upload-btn rv-upload-btn-load rv-manual-load">Load</button>
            </div>
          </div>
          <div class="rv-rfam-panel">
            <div class="rv-upload-hdr rv-drag-handle">
              <h3>Load Rfam alignment</h3>
              <button class="rv-rfam-x rv-upload-x" title="Close">&#x2715;</button>
            </div>
            <div class="rv-upload-section">
              <div class="rv-upload-lbl">Rfam family ID <span>(e.g. RF00162)</span></div>
              <input class="rv-rfam-input" type="text" placeholder="RF00162" spellcheck="false">
            </div>
            <div class="rv-rfam-spinner">Loading alignment&#8230;</div>
            <div class="rv-rfam-status rv-upload-status"></div>
            <div class="rv-upload-actions">
              <button class="rv-upload-btn rv-upload-btn-cancel rv-rfam-cancel">Cancel</button>
              <button class="rv-upload-btn rv-upload-btn-load rv-rfam-load">Load</button>
            </div>
          </div>
          <div class="rv-aln-legend"><div class="rv-aln-legend-cols"><div class="rv-aln-legend-col"><div class="rv-aln-legend-hdr">nucleotide present</div><div class="rv-aln-legend-row"><svg width="11" height="11" viewBox="0 0 11 11"><circle cx="5.5" cy="5.5" r="4.5" fill="#cc0000" stroke="#111" stroke-width="1"/></svg><span>97%</span></div><div class="rv-aln-legend-row"><svg width="11" height="11" viewBox="0 0 11 11"><circle cx="5.5" cy="5.5" r="4.5" fill="#111111" stroke="#111" stroke-width="1"/></svg><span>90%</span></div><div class="rv-aln-legend-row"><svg width="11" height="11" viewBox="0 0 11 11"><circle cx="5.5" cy="5.5" r="4.5" fill="#888888" stroke="#111" stroke-width="1"/></svg><span>75%</span></div><div class="rv-aln-legend-row"><svg width="11" height="11" viewBox="0 0 11 11"><circle cx="5.5" cy="5.5" r="4.5" fill="#fff" stroke="#111" stroke-width="1.5"/></svg><span>50%</span></div></div><div class="rv-aln-legend-col"><div class="rv-aln-legend-hdr">nucleotide identity</div><div class="rv-aln-legend-row"><b style="color:#cc0000;font-size:14px">N</b><span>97%</span></div><div class="rv-aln-legend-row"><b style="color:#111111;font-size:14px">N</b><span>90%</span></div><div class="rv-aln-legend-row"><b style="color:#888888;font-size:14px">N</b><span>75%</span></div></div><div class="rv-aln-legend-col"><div class="rv-aln-legend-hdr">base-pair type</div><div class="rv-aln-legend-row"><b style="color:#111111;font-size:14px">N</b><svg width="18" height="11" viewBox="0 0 18 11" style="flex-shrink:0"><line x1="1" y1="5.5" x2="17" y2="5.5" stroke="var(--rv-basepair,#1f2328)" stroke-width="1.5"/></svg><b style="color:#111111;font-size:14px">N</b><span>Canonical</span></div><div class="rv-aln-legend-row"><b style="color:#111111;font-size:14px">N</b><svg width="18" height="11" viewBox="0 0 18 11" style="flex-shrink:0"><circle cx="9" cy="5.5" r="2" fill="var(--rv-noncanon-dot,var(--rv-basepair,#1f2328))"/></svg><b style="color:#111111;font-size:14px">N</b><span>Non-canonical</span></div></div></div></div>
          <div class="rv-legend">
            <h4>Value</h4>
            <div class="rv-legend-gradient"></div>
            <div class="rv-legend-labels"></div>
            <div class="rv-legend-nan" style="display:none"></div>
          </div>
          <div class="rv-pal-legend"></div>
          <div class="rv-pal-legend rv-prob-legend"></div>
          <div class="rv-outline-legend"></div>
          <div class="rv-lw-legend"></div>
          <div class="rv-outline-bar">
            <span class="rv-outline-to">Add to</span>
            <select class="rv-outline-target" title="Where the next range picked on the backbone goes: a new domain, or an existing one"></select>
            <input type="color" class="rv-outline-color" value="#e6194b" title="Colour of the next domain">
            <span class="rv-outline-hint"></span>
            <button class="rv-outline-from-sel" title="Make a domain out of the current selection (pick it in the sequence strip)">From selection</button>
            <button class="rv-outline-edit" title="Names, colours and bounds of every domain">Edit domains</button>
            <button class="rv-outline-undo" title="Remove the last domain or range added">Undo</button>
          </div>
          <div class="rv-pk-panels"></div>
          <div class="rv-about-panel">
            <div class="rv-upload-hdr rv-drag-handle">
              <h3 style="margin:0;font-weight:600">About</h3>
              <button class="rv-upload-x rv-about-x" title="Close">&#x2715;</button>
            </div>
            <div class="rv-about-logo"><img src="data:image/png;base64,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" style="width:90px;height:90px;object-fit:contain;display:block;margin:0 auto"><br/></div>
            <p class="rv-about-name">RFview</p>
            <p class="rv-about-ver">v1.2.2</p>
			<p class="rv-about-desc">RNA Framework Structure Viewer</p>
            <p style="font-size:11px;color:var(--rv-muted,#656d76);margin:0 0 10px">Author: Danny Incarnato<br>(dincarnato[at]rnaframework.com)</p>
			<p style="font-size:11px;color:var(--rv-muted,#656d76);margin:0 0 10px"><b>Note: </b>The Radiate layout was ported from Yann Ponty's <a href="https://github.com/yannponty/VARNA" target="_blank">VARNA</a>,<br>while the NAView layout was ported from <a href="https://github.com/ViennaRNA/RNAcode/blob/master/librna/naview.c" target="_blank">Ivo Hofacker's adaptation</a> of Bruccoleri & Heinrich original algorithm.</p>
			<p>&nbsp;<p/>
            <div class="rv-about-links">
			  <p><a class="rv-about-link" href="https://github.com/dincarnato/RFviewJS" target="_blank"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" style="vertical-align:middle;margin-right:3px"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"/></svg>GitHub</a></p>
              <p><a class="rv-about-link" href="https://rfviewjs-docs.readthedocs.io" target="_blank"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle;margin-right:3px;margin-left:20px;"><path d="M2 3h5a2 2 0 0 1 2 2v8a1.5 1.5 0 0 0-1.5-1.5H2z"/><path d="M14 3H9a2 2 0 0 0-2 2v8a1.5 1.5 0 0 1 1.5-1.5H14z"/></svg>Docs</a></p>
            </div>
          </div>
          <div class="rv-settings-panel">
            <div class="rv-upload-hdr rv-drag-handle">
              <h3>Settings</h3>
              <button class="rv-upload-x rv-settings-x" title="Close">&#x2715;</button>
            </div>
            <div class="rv-settings-tabs">
              <button class="rv-settings-tab rv--active" data-tab="appearance">Appearance</button>
              <button class="rv-settings-tab" data-tab="colormap">Reactivity</button>
              <button class="rv-settings-tab rv-tab-pairprob" data-tab="pairprob" style="display:none">Probability</button>
              <button class="rv-settings-tab rv-tab-pannot" data-tab="pannot" style="display:none">Annotations</button>
              <button class="rv-settings-tab rv-tab-outline" data-tab="outline" style="display:none">Outline</button>
              <button class="rv-settings-tab" data-tab="general">General</button>
            </div>
            <div class="rv-settings-body">
              <div class="rv-settings-pane rv--active" data-pane="appearance">
                <div class="rv-setting-row"><span class="rv-setting-label">Backbone color</span>
                  <input type="color" class="rv-set-backbone" value="#8c959f"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">Bond color</span>
                  <input type="color" class="rv-set-basepair" value="#111111"></div>
                <div class="rv-setting-row rv-row-radius"><span class="rv-setting-label">Circle size  <span class="rv-setting-val rv-val-radius">12</span></span>
                  <input type="range" class="rv-set-radius" min="1" max="30" step="1" value="12"></div>
                <div class="rv-setting-row rv-row-lbl-font"><span class="rv-setting-label">Base font  <span class="rv-setting-val rv-val-lbl-font">16</span></span>
                  <input type="range" class="rv-set-lbl-font" min="1" max="30" step="1" value="16"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">Index font  <span class="rv-setting-val rv-val-idx-font">16</span></span>
                  <input type="range" class="rv-set-idx-font" min="1" max="30" step="1" value="16"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">PNG export scale  <span class="rv-setting-val rv-val-png">2</span>x</span>
                  <input type="range" class="rv-set-png" min="1" max="8" step="1" value="2"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">Color domains <span style="color:var(--rv-muted,#656d76);font-size:11px">(Outline tab)</span></span>
                  <input type="checkbox" class="rv-set-domcolors" style="width:15px;height:15px;cursor:pointer;accent-color:var(--rv-accent,#0969da)"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">Color by nucleotide</span>
                  <input type="checkbox" class="rv-set-nuc-on" style="width:15px;height:15px;cursor:pointer;accent-color:var(--rv-accent,#0969da)"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">A / C / G / U</span>
                  <span><input type="color" class="rv-set-nuc" data-nuc="A"><input type="color" class="rv-set-nuc" data-nuc="C"><input type="color" class="rv-set-nuc" data-nuc="G"><input type="color" class="rv-set-nuc" data-nuc="U"></span></div>
              </div>
              ${_cmPaneHtml('colormap', true)}
              ${_cmPaneHtml('pairprob', false)}
              <div class="rv-settings-pane rv-set-pannot-pane" data-pane="pannot">
                <div class="rv-setting-row"><span class="rv-setting-label">Opacity <span class="rv-setting-val rv-val-pa-opac">0.3</span></span>
                  <input type="range" class="rv-set-pa-opac" min="0.05" max="1" step="0.05" value="0.3"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">Line width <span class="rv-setting-val rv-val-pa-stroke">1.5</span></span>
                  <input type="range" class="rv-set-pa-stroke" min="0.5" max="6" step="0.5" value="1.5"></div>
                <div class="rv-setting-row"><span class="rv-setting-label">Pair box padding <span class="rv-setting-val rv-val-pa-pad">16</span></span>
                  <input type="range" class="rv-set-pa-pad" min="4" max="40" step="1" value="16"></div>
                <div class="rv-pa-colors"></div>
                <div class="rv-ha-settings" style="display:none">
                  <hr style="margin:8px 0;border:none;border-top:1px solid var(--rv-border,#d0d7de)">
                  <div class="rv-setting-row"><span class="rv-setting-label">Helix box opacity <span class="rv-setting-val rv-val-ha-opac">0.5</span></span>
                    <input type="range" class="rv-set-ha-opac" min="0.02" max="1" step="0.01" value="0.5"></div>
                  <div class="rv-setting-row"><span class="rv-setting-label">Helix box padding <span class="rv-setting-val rv-val-ha-pad">25</span></span>
                    <input type="range" class="rv-set-ha-pad" min="4" max="48" step="1" value="25"></div>
                  <div class="rv-setting-row"><span class="rv-setting-label">Helix box color</span>
                    <input type="color" class="rv-set-ha-color" value="#ef4444" style="width:44px;height:24px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;cursor:pointer;padding:1px 2px"></div>
                </div>
              </div>
              <div class="rv-settings-pane" data-pane="outline">
                <div class="rv-setting-row"><span class="rv-setting-label">Line width  <span class="rv-setting-val rv-val-outline-w">25</span></span>
                  <input type="range" class="rv-set-outline-w" min="1" max="60" step="1" value="25"></div>
                <div class="rv-outline-cols"><span>Domain</span><span class="rv-outline-col-n">Start</span><span class="rv-outline-col-n">End</span><span style="width:22px"></span><span style="width:30px"></span><span style="width:22px"></span><span style="width:22px"></span></div>
                <div class="rv-outline-list"></div>
                <button class="rv-stop-add rv-outline-add">+ Add domain</button>
                <button class="rv-stop-add rv-outline-add-sel">+ From selection</button>
              </div>
              <div class="rv-settings-pane" data-pane="general">
                <div class="rv-setting-row" style="align-items:center;justify-content:flex-start;gap:8px">
                  <input type="checkbox" class="rv-set-relaxed-seq" id="rv-set-relaxed-seq-${this._uid}" checked style="width:15px;height:15px;cursor:pointer;accent-color:var(--rv-accent,#0969da)">
                  <label for="rv-set-relaxed-seq-${this._uid}" style="cursor:pointer;font-size:13px;user-select:none">Allow non-standard characters in sequence</label>
                </div>
                <div class="rv-setting-row" style="align-items:center;gap:8px">
                  <input type="checkbox" class="rv-set-pairtypes" id="rv-set-pairtypes-${this._uid}" style="width:15px;height:15px;cursor:pointer;accent-color:var(--rv-accent,#0969da)">
                  <label for="rv-set-pairtypes-${this._uid}" style="cursor:pointer;font-size:13px;user-select:none">Show base-pair types (Leontis-Westhof)</label>
                </div>
                <div class="rv-setting-row" style="align-items:center;justify-content:flex-start;gap:8px">
                  <input type="checkbox" class="rv-set-ext-mirror" id="rv-set-ext-mirror-${this._uid}" style="width:15px;height:15px;cursor:pointer;accent-color:var(--rv-accent,#0969da)">
                  <label for="rv-set-ext-mirror-${this._uid}" style="cursor:pointer;font-size:13px;user-select:none">Allow helix mirroring in Extended Radiate</label>
                </div>
                <div class="rv-setting-row" style="align-items:center;justify-content:flex-start;gap:8px">
                  <input type="checkbox" class="rv-set-rad-nomirror" id="rv-set-rad-nomirror-${this._uid}" style="width:15px;height:15px;cursor:pointer;accent-color:var(--rv-accent,#0969da)">
                  <label for="rv-set-rad-nomirror-${this._uid}" style="cursor:pointer;font-size:13px;user-select:none">Disable helix mirroring in Radiate</label>
                </div>
              </div>
            </div>
            <div class="rv-upload-actions">
              <button class="rv-upload-btn rv-upload-btn-load rv-settings-reset">Reset defaults</button>
            </div>
          </div>
          <div class="rv-upload-panel">
            <div class="rv-upload-hdr rv-drag-handle">
              <h3>Load data</h3>
              <button class="rv-upload-x" title="Close">&#x2715;</button>
            </div>
            <div class="rv-upload-section">
              <div class="rv-upload-lbl">Structure files <span>(dot-bracket, CT, RDAT, or Stockholm)</span></div>
              <div class="rv-upload-drop rv-upload-drop-db">
                <input type="file" class="rv-file-db" accept="${_DB_EXTS.map(e => '.' + e).join(',')}" multiple>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 2H4a1 1 0 00-1 1v10a1 1 0 001 1h8a1 1 0 001-1V6L9 2z"/><polyline points="9,2 9,6 13,6"/></svg>
                Drop structure files here or click to browse
              </div>
              <div class="rv-struct-order">
                <div class="rv-upload-lbl">Structure order <span>drag ↑↓ to rearrange</span></div>
                <div class="rv-struct-order-list"></div>
              </div>
            </div>
            <div class="rv-loaded-struct-wrap rv-struct-order" style="display:none">
              <div class="rv-upload-lbl">Structures in viewer <span>↑↓ to match with files below</span></div>
              <div class="rv-loaded-struct-list rv-struct-order-list"></div>
            </div>
            <div class="rv-upload-section">
              <div class="rv-upload-lbl">Reactivity files <span>(RNA Framework's XML file)</span></div>
              <div class="rv-upload-drop rv-upload-drop-xml">
                <input type="file" class="rv-file-xml" accept=".xml" multiple>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 2H4a1 1 0 00-1 1v10a1 1 0 001 1h8a1 1 0 001-1V6L9 2z"/><polyline points="9,2 9,6 13,6"/><line x1="5" y1="9" x2="11" y2="9"/><line x1="5" y1="11.5" x2="9" y2="11.5"/></svg>
                Drop .xml files here or click to browse
              </div>
              <div class="rv-xml-order rv-struct-order">
                <div class="rv-upload-lbl">Reactivity order <span>↑↓ to rearrange · matched positionally to structures</span></div>
                <div class="rv-xml-order-list rv-struct-order-list"></div>
              </div>
            </div>
            <div class="rv-xml-target" style="display:none">
              <div class="rv-upload-lbl">Apply reactivity to <span>select one or more</span></div>
              <div class="rv-xml-target-list"></div>
            </div>
            <div class="rv-upload-section" style="margin-top:12px">
              <div class="rv-upload-lbl">Pair annotations <span>(TSV, dot-plot .dp, R-scape's .cov/.helixcov, or RNApolis/DSSR pair types)</span></div>
              <div class="rv-upload-drop rv-upload-drop-annot">
                <input type="file" class="rv-file-annot" accept=".tsv,.txt,.dp,.cov,.helixcov,.csv,.json,.out" multiple>
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M9 2H4a1 1 0 00-1 1v10a1 1 0 001 1h8a1 1 0 001-1V6L9 2z"/><polyline points="9,2 9,6 13,6"/><line x1="5" y1="9" x2="7" y2="9"/><line x1="9" y1="9" x2="11" y2="9"/><line x1="5" y1="11.5" x2="7" y2="11.5"/><line x1="9" y1="11.5" x2="11" y2="11.5"/></svg>
                Drop tab-separated annotation files here or click to browse
              </div>
            </div>
            <div class="rv-annot-target" style="display:none">
              <div class="rv-upload-lbl">Apply annotation to <span>select one structure</span></div>
              <div class="rv-annot-target-list"></div>
            </div>
            <div class="rv-upload-status"></div>
            <div class="rv-upload-actions">
              <button class="rv-upload-btn rv-upload-btn-cancel">Cancel</button>
              <button class="rv-upload-btn rv-upload-btn-load" disabled>Load</button>
            </div>
          </div>
        </div>
        <div class="rv-statusbar"${this._showStatusBar ? '' : ' style="display:none"'}>
          <span><span class="rv-dot"></span><span class="rv-sb-seq">-</span></span>
          <span><span class="rv-sb-seqview" title="Show the sequence, and select nucleotides in it">Sequence</span></span>
          <span class="rv-sb-overlap" style="display:none"><span class="rv-sb-clash"></span><span class="rv-sb-mark" title="Mark the overlapping nucleotides in the drawing">show</span><span class="rv-sb-relax" title="Push the overlapping parts apart, keeping the helices rigid">Unclutter</span></span>
          <span class="rv-sb-pairs">- pairs</span>
          <span>&nbsp;</span>
        </div>`;
			this._container.appendChild(root);
			this._root = root;
			// Cache DOM references
			const q = s => root.querySelector(s);
			this._zoomLbl = q('.rv-zoom-lbl');
			this._canvas = q('.rv-canvas');
			this._svgEl = q('.rv-svg');
			this._scene = q('.rv-scene');
			this._loadingEl = q('.rv-loading');
			this._loadingEl_msg = this._loadingEl?.querySelector('.rv-loading-msg');
			this._errEl = q('.rv-error');
			this._errDialog = q('.rv-error-dialog');
			this._errDialogBody = q('.rv-error-dialog-body');
			this._structWrap = q('.rv-struct-wrap');
			this._alnViewEl = q('.rv-aln-view');
			this._alnBtn = q('.rv-btn-aln');
			if (this._alnBtn) this._alnBtn.addEventListener('click', () => this._toggleAlnView());
			this._structBar = q('.rv-struct-bar');
			this._structArrowL = q('.rv-struct-arrow-l');
			this._structArrowR = q('.rv-struct-arrow-r');
			this._tooltip = q('.rv-tooltip');
			this._legend = q('.rv-legend');
			this._legendGrad = q('.rv-legend-gradient');
			this._legendLabels = q('.rv-legend-labels');
			this._legendNaN = q('.rv-legend-nan');
			this._palLegend = q('.rv-pal-legend');
			this._probLegend = q('.rv-prob-legend');
			this._pkPanelsEl = q('.rv-pk-panels');
			// ResizeObserver to re-scale overlays whenever canvas changes size
			if (typeof ResizeObserver !== 'undefined') {
				this._resizeObserver = new ResizeObserver(() => { this._scaleOverlays(); this._fitToolbar(); });
				this._resizeObserver.observe(this._canvas || this._root);
			}
			this._rotRing = q('.rv-rot-ring');
			this._selUI = q('.rv-sel-ui');
			this._rotCirc = q('.rv-rot-circ');
			this._rotLine = q('.rv-rot-line');
			this._sbSeq = q('.rv-sb-seq');
			this._seqView = q('.rv-seqview');
			this._sbOverlap = q('.rv-sb-overlap');
			this._sbClash = q('.rv-sb-clash');
			this._sbMark = q('.rv-sb-mark');
			this._sbMark?.addEventListener('click', () => this.setShowOverlaps(!this._showClashes));
			q('.rv-sb-relax')?.addEventListener('click', () => this.relaxLayout());
			this._bindSeqView(q('.rv-sb-seqview'));
			this._sbPairs = q('.rv-sb-pairs');
			this._chkOutline = q('.rv-chk-outline');
			this._outlineLegend = q('.rv-outline-legend');
			this._lwLegend = q('.rv-lw-legend');
			this._outlineBar = q('.rv-outline-bar');
			this._outlineColorIn = q('.rv-outline-color');
			this._chkIndices = q('.rv-chk-indices');
			this._chkColors = q('.rv-chk-colors');
			this._chkPAnnot = q('.rv-chk-pannot');
			this._chkCovCanon = q('.rv-chk-cov-canon');
			this._chkPk = q('.rv-chk-pk');
			this._chkR3dInsets = q('.rv-chk-r3d-insets');
			this._chkR3dLabels = q('.rv-chk-r3d-labels');
			this._chkSsEnds = q('.rv-chk-ssends');
			this._chkWeight = q('.rv-chk-weight');
			this._alnLegend = q('.rv-aln-legend');
			this._showPseudoknots = this._constructorConfig?.showPseudoknots !== false;
			if (this._chkPk) this._chkPk.classList.toggle('rv--active', this._showPseudoknots);
			this._showR3dInsets = this._constructorConfig?.showInsets !== false;
			this._showR3dLabels = this._constructorConfig?.showLabels !== false;
			if (this._chkR3dInsets) this._chkR3dInsets.classList.toggle('rv--active', this._showR3dInsets);
			if (this._chkR3dLabels) this._chkR3dLabels.classList.toggle('rv--active', this._showR3dLabels);
			this._showSsEnds = this._constructorConfig?.showSsEnds === true;
			if (this._chkSsEnds) this._chkSsEnds.classList.toggle('rv--active', this._showSsEnds);
			this._useWeighting = this._constructorConfig?.weighting !== false; // Sequence weighting on by default
			if (this._chkWeight) this._chkWeight.classList.toggle('rv--active', this._useWeighting);
			this._layoutBtn = q('.rv-btn-layout');
			this._uploadBtn = q('.rv-btn-upload');
			this._cleanBtn = q('.rv-btn-clean');
			this._manualBtn = q('.rv-btn-manual');
			this._cleanOneBtn = q('.rv-btn-clean-one');
			this._settingsBtn = q('.rv-btn-settings');
			this._aboutBtn = q('.rv-btn-about');
			this._toolbarPosBtn = q('.rv-btn-toolbar-pos');
			this._aboutPanel = q('.rv-about-panel');
			this._settingsPanel = q('.rv-settings-panel');
			this._manualPanel = q('.rv-manual-panel');
			this._uploadPanel = q('.rv-upload-panel');
			this._rfamBtn = q('.rv-btn-rfam');
			this._rfamPanel = q('.rv-rfam-panel');
			this._upFileDb = q('.rv-file-db');
			this._upFileXml = q('.rv-file-xml');
			this._upStatus = this._uploadPanel ? this._uploadPanel.querySelector('.rv-upload-status') : null;
			this._upLoadBtn = this._uploadPanel ? this._uploadPanel.querySelector('.rv-upload-btn-load') : null;
			this._upStructOrder = q('.rv-struct-order');
			this._upStructOrderList = q('.rv-struct-order-list');
			this._upXmlOrder = q('.rv-xml-order');
			this._upXmlOrderList = q('.rv-xml-order-list');
			this._upXmlTargetSection = q('.rv-xml-target');
			this._upXmlTargetList = q('.rv-xml-target-list');
			this._upLoadedStructWrap = q('.rv-loaded-struct-wrap');
			this._upLoadedStructList = q('.rv-loaded-struct-list');
			this._loadedStructsOrder = [];
			this._upFileAnnot = q('.rv-file-annot');
			this._upAnnotTargetSection = q('.rv-annot-target');
			this._upAnnotTargetList = q('.rv-annot-target-list');
			this._accumulatedAnnotFiles = [];
			this._pendingAnnotData = []; // [{filename, pairs:[{i,j,category}]}]
			this._pendingStructures = [];
			this._pendingXmlData = []; // Pre-parsed xml records, user-ordered
		}
		// Event wiring
		_bindEvents() {
			const on = (sel, evt, fn) => {
				const el = this._root.querySelector(sel);
				if (el) el.addEventListener(evt, fn);
			};
			on('.rv-zoom-in', 'click', () => this._zoomBy(1.2));
			on('.rv-zoom-out', 'click', () => this._zoomBy(1 / 1.2));
			on('.rv-fit', 'click', () => this.fit());
			on('.rv-chk-autofit', 'click', e => {
				this._autoRefit = !this._autoRefit;
				e.currentTarget.classList.toggle('rv--active', this._autoRefit);
			});
			on('.rv-reset', 'click', () => this.reset());
			on('.rv-save', 'click', () => this._saveSVG());
			on('.rv-save-png', 'click', () => this.savePNG());
			on('.rv-save-layout', 'click', () => this.saveLayout());
			if (this._layoutBtn) {
				this._layoutBtn.addEventListener('click', () => this.toggleLayout());
			}
			if (this._chkIndices) {
				this._chkIndices.addEventListener('click', () => {
					this._showIndices = !this._showIndices;
					this._chkIndices.classList.toggle('rv--active', this._showIndices);
					if (!this._alnActive) this._render();
				});
			}
			if (this._chkColors) {
				this._chkColors.addEventListener('click', () => {
					this._showColors = !this._showColors;
					this._chkColors.classList.toggle('rv--active', this._showColors);
					this._updateLegendVisibility();
					if (!this._alnActive) this._render();
				});
			}
			if (this._chkPk) {
				this._chkPk.addEventListener('click', () => {
					this._showPseudoknots = !this._showPseudoknots;
					this._chkPk.classList.toggle('rv--active', this._showPseudoknots);
					if (!this._alnActive) this._render();
				});
			}
			if (this._chkOutline) this._chkOutline.addEventListener('click', () => this.setOutlineMode(!this._outlineMode));
			if (this._outlineBar) {
				this._outlineColorIn.addEventListener('input', () => this._refreshOutlinePreview());
				this._outlineBar.querySelector('.rv-outline-from-sel').addEventListener('click', () => {
					if (!this.addDomainFromSelection()) this._showErrorDialog?.('Select the bases of the domain first: open the sequence strip from the status bar and drag over them.');
				});
				this._outlineBar.querySelector('.rv-outline-edit').addEventListener('click', () => {
					this._openSettings();
					this._settingsPanel?.querySelector('.rv-settings-tab[data-tab="outline"]')?.click();
				});
				// Add to: ranges picked on the backbone make a new domain, or join the chosen one
				this._outlineBar.querySelector('.rv-outline-target').addEventListener('change', e => {
					this._outlineTarget = this._outlineDomains(false)[+e.target.value] || null;
					this._updateOutlineBar();
					this._refreshOutlinePreview();
				});
				this._outlineBar.querySelector('.rv-outline-undo').addEventListener('click', () => this._undoOutline());
			}
			if (this._chkR3dInsets) {
				this._chkR3dInsets.addEventListener('click', () => {
					this._showR3dInsets = !this._showR3dInsets;
					this._chkR3dInsets.classList.toggle('rv--active', this._showR3dInsets);
					if (!this._alnActive) this._render();
				});
			}
			if (this._chkR3dLabels) {
				this._chkR3dLabels.addEventListener('click', () => {
					this._showR3dLabels = !this._showR3dLabels;
					this._chkR3dLabels.classList.toggle('rv--active', this._showR3dLabels);
					if (!this._alnActive) this._render();
				});
			}
			if (this._chkSsEnds) {
				this._chkSsEnds.addEventListener('click', () => {
					this._showSsEnds = !this._showSsEnds;
					this._chkSsEnds.classList.toggle('rv--active', this._showSsEnds);
					if (!this._alnActive) this._rebuildCurrentLayout();
				});
			}
			if (this._chkWeight) {
				this._chkWeight.addEventListener('click', () => {
					this._useWeighting = !this._useWeighting;
					this._chkWeight.classList.toggle('rv--active', this._useWeighting);
					this._updateWeightTitle();
					this._applyWeighting(); // Updates data even in alignment view, renders only in structure view
				});
			}
			if (this._chkPAnnot) {
				this._chkPAnnot.addEventListener('click', () => {
					if (!this._alnActive) this.setShowPairAnnotations(!this._showPairAnnotations);
					else {
						this._showPairAnnotations = !this._showPairAnnotations;
						this._chkPAnnot.classList.toggle('rv--active', this._showPairAnnotations);
					}
				});
			}
			if (this._chkCovCanon) {
				this._chkCovCanon.addEventListener('click', () => {
					if (this._alnActive) return;
					this._covCanonMode = !this._covCanonMode;
					this._chkCovCanon.classList.toggle('rv--active', this._covCanonMode);
					this._applyCovCanonColoring();
				});
			} // Upload panel
			if (this._uploadBtn) {
				this._uploadBtn.addEventListener('click', () => this._showUploadPanel());
			}
			if (this._cleanBtn) {
				this._cleanBtn.addEventListener('click', () => this.clear());
			}
			if (this._manualBtn) {
				this._manualBtn.addEventListener('click', () => this._openManualDialog());
			}
			if (this._manualPanel) {
				this._makeDraggable(this._manualPanel);
			}
			if (this._cleanOneBtn) {
				this._cleanOneBtn.addEventListener('click', () => this.clearCurrent());
			}
			if (this._aboutBtn) {
				this._aboutBtn.addEventListener('click', () => this._openAbout());
			}
			if (this._rfamBtn) {
				this._rfamBtn.addEventListener('click', () => this._openRfam());
			}
			if (this._toolbarPosBtn) {
				this._toolbarPosBtn.addEventListener('click', () => this._toggleToolbarPos());
			}
			if (this._settingsBtn) {
				this._settingsBtn.addEventListener('click', () => this._openSettings());
			}
			if (this._settingsPanel) {
				this._settingsPanel.querySelector('.rv-settings-x').addEventListener('click', () => this._settingsPanel.classList.remove('rv-visible'));
				this._bindSettingsEvents();
				this._makeDraggable(this._settingsPanel);
			}
			if (this._errDialog) {
				const closeErrDialog = () => this._errDialog.classList.remove('rv-visible');
				this._errDialog.querySelector('.rv-error-dialog-x').addEventListener('click', closeErrDialog);
				this._errDialog.querySelector('.rv-error-dialog-ok').addEventListener('click', closeErrDialog);
				this._makeDraggable(this._errDialog);
			}
			if (this._aboutPanel) {
				this._aboutPanel.querySelector('.rv-about-x').addEventListener('click', () => this._aboutPanel.classList.remove('rv-visible'));
				this._makeDraggable(this._aboutPanel);
			}
			if (this._uploadPanel) {
				const hidePanel = () => this._hideUploadPanel();
				this._uploadPanel.querySelector('.rv-upload-x').addEventListener('click', hidePanel);
				this._uploadPanel.querySelector('.rv-upload-btn-cancel').addEventListener('click', hidePanel);
				this._makeDraggable(this._uploadPanel);
				// Drag-over highlight, stopPropagation prevents canvas drop handler from also firing
				for (const drop of this._uploadPanel.querySelectorAll('.rv-upload-drop')) {
					drop.addEventListener('dragover', e => {
						e.preventDefault();
						e.stopPropagation();
						drop.classList.add('rv--drag');
					});
					drop.addEventListener('dragleave', e => {
						e.stopPropagation();
						drop.classList.remove('rv--drag');
					});
					drop.addEventListener('drop', e => {
						e.preventDefault();
						e.stopPropagation();
						drop.classList.remove('rv--drag');
						this._canvas.classList.remove('rv--drop-hover');
						const input = drop.querySelector('input[type=file]');
						if (input) {
							input.files = e.dataTransfer.files;
							input.dispatchEvent(new Event('change'));
						}
					});
				}
				// Drops on any zone above set the zone's input and dispatch 'change', so there is one path per kind
				this._upFileDb.addEventListener('change', () => this._onUploadInput('db'));
				this._upFileXml.addEventListener('change', () => this._onUploadInput('xml'));
				this._upFileAnnot?.addEventListener('change', () => this._onUploadInput('annot'));
				if (this._upLoadBtn) this._upLoadBtn.addEventListener('click', () => this._loadFromFiles());
			}
			if (this._rfamPanel) {
				const rfamClose = () => {
					this._rfamPanel.classList.remove('rv-visible');
					this._rfamPanel.querySelector('.rv-rfam-input').value = '';
					this._rfamPanel.querySelector('.rv-rfam-status').textContent = '';
					this._rfamPanel.querySelector('.rv-rfam-spinner').classList.remove('rv--active');
				};
				this._rfamPanel.querySelector('.rv-rfam-x').addEventListener('click', rfamClose);
				this._rfamPanel.querySelector('.rv-rfam-cancel').addEventListener('click', rfamClose);
				this._makeDraggable(this._rfamPanel);
				this._rfamPanel.querySelector('.rv-rfam-load').addEventListener('click', () => {
					const id = this._rfamPanel.querySelector('.rv-rfam-input').value.trim();
					const status = this._rfamPanel.querySelector('.rv-rfam-status');
					const spinner = this._rfamPanel.querySelector('.rv-rfam-spinner');
					if (!/^RF\d+$/i.test(id)) {
						status.textContent = 'Invalid ID - must be RF followed by digits (e.g. RF00162)';
						status.classList.add('rv--err');
						return;
					}
					status.textContent = '';
					status.classList.remove('rv--err');
					spinner.classList.add('rv--active');
					this.fetchRfam(id.toUpperCase()).then(() => {
						rfamClose();
					}).catch(err => {
						spinner.classList.remove('rv--active');
						status.textContent = `Failed to load ${id}: ${err.message}`;
						status.classList.add('rv--err');
					});
				});
			}
			this._svgEl.addEventListener('wheel', e => {
				e.preventDefault();
				const rect = this._svgEl.getBoundingClientRect();
				const mx = e.clientX - rect.left,
					my = e.clientY - rect.top;
				const f = e.deltaY < 0 ? 1.12 : 1 / 1.12;
				const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this._vscale * f));
				const actualF = newScale / this._vscale;
				this._vscale = newScale;
				this._vx = mx - actualF * (mx - this._vx);
				this._vy = my - actualF * (my - this._vy);
				this._applyTransform();
			}, {
				passive: false
			});
			this._svgEl.addEventListener('mousedown', e => this._onMouseDown(e));
			this._selRect = document.createElementNS(NS, 'rect');
			this._selRect.style.cssText = 'display:none;pointer-events:none;fill:#0969da1a;stroke:#0969da;stroke-width:1;stroke-dasharray:4 3';
			this._svgEl.appendChild(this._selRect);
			this._svgEl.addEventListener('contextmenu', e => { if (e.target.closest('[data-idx]')) e.preventDefault(); });
			// Global move / up, keep as bound refs so destroy() can remove them
			this._boundMove = e => this._onMouseMove(e);
			this._boundUp = e => this._onMouseUp(e);
			window.addEventListener('mousemove', this._boundMove);
			window.addEventListener('mouseup', this._boundUp);
			// Cmd-S (macOS) / Ctrl-S (other) shortcut to save current structure as SVG
			_liveViewers.add(this);
			this._boundKeyDown = e => {
				if (e.key === 'Escape' && this._sel.size && (_liveViewers.size === 1 || this._root.matches(':hover'))) {
					this._sel.clear();
					this._render();
				}
				if (e.key === 'Escape' && this._outlinePick && (_liveViewers.size === 1 || this._root.matches(':hover'))) {
					this._cancelOutlinePick();
					return;
				}
				if (e.key === 'Escape' && this._sel.size) {
					this._beginUndo();
					this._sel.clear();
					this._commitUndo();
					this._render();
				}
				if ((e.metaKey || e.ctrlKey) && 'zyZY'.includes(e.key) && this._rna) {
					if (_liveViewers.size > 1 && !this._root.matches(':hover') && !this._root.contains(document.activeElement)) return;
					const tag0 = document.activeElement?.tagName?.toLowerCase();
					if (tag0 === 'input' || tag0 === 'textarea') return;
					e.preventDefault();
					if (e.key.toLowerCase() === 'y' || e.shiftKey) this.redo();
					else this.undo();
					return;
				}
				if ((e.metaKey || e.ctrlKey) && e.key === 's') {
					// Several viewers on the page: only the hovered / focused one saves
					if (_liveViewers.size > 1 && !this._root.matches(':hover') && !this._root.contains(document.activeElement)) return;
					const tag = document.activeElement?.tagName?.toLowerCase();
					if (tag !== 'input' && tag !== 'textarea') {
						e.preventDefault();
						this._saveSVG();
					}
				}
			};
			window.addEventListener('keydown', this._boundKeyDown);
			// Alt turns the pointer into a pair of scissors: click a link to put a rotation point on it
			this._boundAltCursor = e => this._canvas.classList.toggle('rv-cut', !!(e.altKey && e.type === 'keydown' && this._rna));
			window.addEventListener('keydown', this._boundAltCursor);
			window.addEventListener('keyup', this._boundAltCursor);
			window.addEventListener('blur', this._boundAltCursor);
			// Drag-and-drop structure files directly onto the canvas
			const DB_EXTS = _DB_EXT_RE;
			this._canvas.addEventListener('dragover', e => {
				if (!this._canvasDrop) return;
				const items = Array.from(e.dataTransfer?.items || []);
				if (items.some(it => it.kind === 'file')) {
					e.preventDefault();
					e.dataTransfer.dropEffect = 'copy';
					// Only highlight canvas when not hovering over a panel
					if (!e.target.closest('.rv-upload-panel, .rv-manual-panel')) this._canvas.classList.add('rv--drop-hover');
				}
			});
			this._canvas.addEventListener('dragleave', e => {
				if (!this._canvasDrop) return;
				if (!this._canvas.contains(e.relatedTarget)) this._canvas.classList.remove('rv--drop-hover');
			});
			this._canvas.addEventListener('drop', async e => {
				e.preventDefault();
				this._canvas.classList.remove('rv--drop-hover');
				if (!this._canvasDrop) return;
				const allFiles = Array.from(e.dataTransfer.files);
				// Pair-type annotations (RNApolis annotator / DSSR) are recognized by content,
				// since both tools write plain .csv / .json / .txt. They apply to the structure
				// already on screen, so they are handled here and not in the upload panel.
				const lwFiles = [],
					layoutFiles = [];
				for (const f of allFiles.filter(f => /\.(csv|json|lw|bp|out|dssr|txt)$/i.test(f.name))) {
					const text = await f.text();
					if (looksLikeLayout(text)) layoutFiles.push({ file: f, text });
					else if (looksLikeLw(text)) lwFiles.push({ file: f, text });
				}
				const rest = allFiles.filter(f => !lwFiles.some(l => l.file === f) && !layoutFiles.some(l => l.file === f));
				const dbFiles = rest.filter(f => DB_EXTS.test(f.name));
				const xmlFiles = rest.filter(f => /\.xml$/i.test(f.name));
				// Silently ignore XML files for Stockholm structures
				const effectiveXmlFiles = this._rna?.baseDisplay ? [] : xmlFiles;
				const dpFiles = rest.filter(f => /\.dp$/i.test(f.name));
				const covFiles = rest.filter(f => /\.(cov|helixcov)$/i.test(f.name));
				// A saved layout applies to the structure on screen, after any structure in the
				// same drop has been loaded
				const applyLayouts = () => {
					for (const l of layoutFiles) {
						try {
							const msg = this.loadLayout(l.text);
							if (msg) this._showErrorDialog(msg);
						} catch (err) {
							this._showErrorDialog(`"${l.file.name}": ${err.message}`);
						}
					}
				};
				if (layoutFiles.length && !dbFiles.length) {
					if (!this._rna) {
						this._showError(`Load a structure before "${layoutFiles[0].file.name}"`);
						return;
					}
					applyLayouts();
					if (!lwFiles.length) return;
				}
				// Pair types dropped without a structure: apply them to what is on screen.
				// Dropped together with one, they ride along with the annotation files below.
				if (lwFiles.length && !dbFiles.length) {
					if (!this._rna) {
						this._showError(`Load a structure before "${lwFiles[0].file.name}"`);
						return;
					}
					let warn = '';
					for (const l of lwFiles) {
						try {
							warn = this.loadPairTypes(l.text) || warn;
						} catch (err) {
							this._showErrorDialog(`"${l.file.name}": ${err.message}`);
							return;
						}
					}
					if (warn) this._showErrorDialog(warn);
					return;
				}
				if (layoutFiles.length && dbFiles.length) this._pendingLayouts = layoutFiles;
				if (!dbFiles.length && !effectiveXmlFiles.length && !covFiles.length && !dpFiles.length) {
					const unrecognized = rest.filter(f =>
						!DB_EXTS.test(f.name) && !/\.(xml|cov|helixcov|dp)$/i.test(f.name)
					);
					if (unrecognized.length) {
						const names = unrecognized.map(f => f.name).join(', ');
						if (this._rna) this._showErrorDialog(`Unrecognized file format: ${names}\n\nSupported formats: ${_DB_EXTS.map(e => '.' + e).join(', ')}, .xml, .dp, .cov, .helixcov, plus RNApolis / DSSR pair-type files (.csv, .json)`);
						else this._showError(`Unrecognized file format: ${names}`);
					}
					return;
				}
				if (this._alnActive) this._exitAlnView();
				// Dot-plot-only drop: the probabilities go straight onto the structure in view
				if (!dbFiles.length && !effectiveXmlFiles.length && !covFiles.length && this._rna) {
					try { this.loadPairProbabilities(await this._readFileText(dpFiles[0])); }
					catch (err) { this._showErrorDialog(`${dpFiles[0].name}: ${err.message}`); }
					return;
				}
				// XML-only drop: open panel showing both the XML ordering list and
				// a reorderable list of all structures that match the XML sequences.
				if (!dbFiles.length && !covFiles.length && effectiveXmlFiles.length && this._rna) {
					this._showUploadPanel();
					this._accumulatedXmlFiles = [...effectiveXmlFiles];
					await this._previewXmlFiles();
					if (!this._pendingXmlData.length) {
						this._hideUploadPanel();
						return;
					}
					const xmlSeqs = new Set(this._pendingXmlData.map(r => normalizeSeq(r.sequence)));
					this._loadedStructsOrder = (this._structures?.length ? this._structures : []).filter(s => xmlSeqs.has(normalizeSeq(s.sequence || '')));
					if (!this._loadedStructsOrder.length) {
						this._hideUploadPanel();
						return;
					}
					this._renderLoadedStructOrder();
					// Positional list replaces the checkbox target section
					if (this._upXmlTargetSection) this._upXmlTargetSection.style.display = 'none';
					return;
				}
				// .cov-only drop: open panel only when a Stockholm structure is loaded
				if (!dbFiles.length && !effectiveXmlFiles.length && covFiles.length && this._rna) {
					const stockholmStructs = (this._structures?.length ? this._structures : []).filter(s => !!s.baseDisplay);
					if (!stockholmStructs.length) return;
					this._showUploadPanel();
					this._accumulatedAnnotFiles = [...covFiles];
					await this._previewAnnotFiles();
					if (!this._pendingAnnotData.length) {
						this._hideUploadPanel();
						return;
					}
					this._loadedStructsOrder = stockholmStructs;
					this._renderLoadedStructOrder();
					// Positional list replaces the radio target section
					if (this._upAnnotTargetSection) this._upAnnotTargetSection.style.display = 'none';
					return;
				}
				// Normal structure file drop, start fresh
				this._resetPendingLoadState();
				this._accumulatedDbFiles = [...dbFiles];
				const dropErrors = await this._previewDbFiles();
				if (this._pendingStructures.length === 0) {
					if (dropErrors.length) this._showErrorDialog(dropErrors.join('\n'));
					return;
				}
				// Reactivity (.xml) and covariation files dropped together with the structures
				if (xmlFiles.length) { this._accumulatedXmlFiles = [...xmlFiles]; await this._previewXmlFiles(); }
				if (covFiles.length || dpFiles.length || lwFiles.length) {
					this._accumulatedAnnotFiles = [...covFiles, ...dpFiles, ...lwFiles.map(l => l.file)];
					await this._previewAnnotFiles();
				}
				await this._loadFromFiles();
			});
		}
		// Public API
		// Load (or reload) an RNA structure, accepts the same config object as the constructor
		load(config) {
			if (config && config.plotGaps != null) _stoPlotGaps = !!config.plotGaps;
			this._sel.clear();
			if (config.rfamId) {
				this.fetchRfam(config.rfamId).catch(err => {
					if (this._rna) this._showErrorDialog(err.message);
					else this._showError(err.message);
				});
				return;
			}
			// Raw text shortcut, auto-detects Stockholm / DB / CT format
			if (config.fileText || config.stockholmText) {
				const raw = config.fileText || config.stockholmText;
				const parsed = parseDbFile(raw, config.label || config.filename || '');
				if (!parsed?.length) {
					this._showError('No structure records found in provided config');
					return;
				}
				// If caller explicitly provided a label, use it, which overrides whatever
				// the file itself contains (e.g. #=GF ID in Stockholm).
				if (config.label) {
					if (parsed.length === 1) {
						parsed[0].label = config.label;
					} else {
						parsed.forEach((s, i) => {
							s.label = `${config.label} (${i + 1})`;
						});
					}
				}
				this._initStructures({
					...config,
					structures: parsed
				});
				return;
			}
			// Multiple structures shortcut
			if (config.structures && config.structures.length > 0) {
				this._initStructures(config);
				return;
			}
			// Single structure: validate the pieces here (clear messages), then use the same
			// path as multi-structure configs so state, legends, status bar and switcher are
			// handled identically.
			const { structure } = config;
			const sequence = config.sequence;
			this._errEl.style.display = 'none';
			// No sequence and no structure, then empty/clean start, nothing to render
			if (!sequence && !structure) return;
			// One provided without the other, that's a config mistake, report it
			if (!sequence) {
				this._showError('Structure provided without a sequence');
				return;
			}
			if (!structure) {
				this._showError('Sequence provided without a structure');
				return;
			}
			this._initStructures({
				...config,
				structures: [{
					label: config.label,
					sequence,
					structure,
					values: config.values,
					colorMap: config.colorMap,
					pairAnnotations: config.pairAnnotations,
					pairAnnotColorMap: config.pairAnnotColorMap,
					helixAnnotations: config.helixAnnotations,
					positionLabels: config.positionLabels,
					pairCanonPct: config.pairCanonPct,
				}],
			});
		}
		// Base-pairing probabilities. They live on the structure record (s.pairProbabilities =
		// [{i, j, prob}], 0-based, prob 0 to 1, and s.pairProbColorMap) so they survive reloads,
		// structure switches and re-layouts, and they colour the bonds of the pairs they cover.
		// Only for plain structures, not for Stockholm alignments.
		//
		// Load probabilities onto the current structure: the text of a dot-plot (.dp) file, or
		// an array of {i, j, prob}.
		loadPairProbabilities(data) {
			const s = this._structures?.[this._currentStructIdx];
			if (!this._rna || !s) throw new Error('No structure loaded - call load() first.');
			if (this._rna.baseDisplay) throw new Error('Base-pairing probabilities cannot be loaded onto Stockholm alignments.');
			const probs = this._normPairProbs(data);
			if (!probs) throw new Error('no base-pair probabilities found');
			const n = this._rna.n;
			if (probs.some(p => p.j >= n)) throw new Error(`a pair lies beyond the end of the structure (${n} nt)`);
			if (!probs.some(p => this._rna.pairs[p.i] === p.j || this._rna.pseudoPairs.some(q => q.i === p.i && q.j === p.j)))
				throw new Error('none of the pairs is in the structure');
			s.pairProbabilities = probs;
			if (!s.pairProbColorMap) s.pairProbColorMap = this._getDefaultProbColorMap();
			this._enablePairAnnotToggle();
			this._render();
		}
		clearPairProbabilities() {
			const s = this._structures?.[this._currentStructIdx];
			if (!s) return;
			delete s.pairProbabilities;
			this._render();
		}
		// Colour scale of the probabilities of the current structure: {type, stops, min} as for
		// colorMap, with values between 0 and 1
		setPairProbColorMap(cm) {
			const s = this._structures?.[this._currentStructIdx];
			if (!s) return;
			s.pairProbColorMap = this._normProbColorMap(cm);
			this._render();
		}
		// <10% grey, 10-40% yellow, 40-70% blue, 70-100% green (the RNA Framework colours)
		_getDefaultProbColorMap() {
			return this._normProbColorMap({ type: 'discrete', min: 0, stops: [
				{ value: 0.1, color: '#979797' }, { value: 0.4, color: '#ffcc07' }, { value: 0.7, color: '#478ecc' }, { value: 1, color: '#58b14a' }] });
		}
		_normProbColorMap(cm) {
			if (!cm?.stops?.length) return this._getDefaultProbColorMap();
			return { ...normalizeColorMap({ colorMap: cm }), nanColor: null };
		}
		// Dot-plot text or [{i, j, prob}] as a clean array (pairs ordered i < j), or undefined
		_normPairProbs(data) {
			if (typeof data === 'string') data = parseDpFile(data);
			if (!Array.isArray(data)) return undefined;
			const out = [];
			for (const p of data) {
				const i = Math.min(p?.i, p?.j), j = Math.max(p?.i, p?.j), prob = +p?.prob;
				if (!Number.isInteger(i) || !Number.isInteger(j) || i < 0 || i === j || !(prob >= 0 && prob <= 1)) throw new Error('pairProbabilities: every entry needs integer i, j (0-based) and a prob between 0 and 1');
				out.push({ i, j, prob });
			}
			return out.length ? out : undefined;
		}
		// Structure record of the structure in view when its probabilities are being shown
		_probRec() {
			const s = this._structures?.[this._currentStructIdx];
			return s?.pairProbabilities?.length && this._rna && !this._rna.baseDisplay ? s : null;
		}
		// Bond colour of pair (i, j) from its probability, null when there is none to show
		_probColor(i, j) {
			const s = this._showPairAnnotations ? this._probRec() : null;
			if (!s) return null;
			if (s._probSrc !== s.pairProbabilities) {
				s._probSrc = s.pairProbabilities;
				s._probMap = new Map(s.pairProbabilities.map(p => [pairKey(p.i, p.j), p.prob]));
			}
			const prob = s._probMap.get(pairKey(i, j));
			return prob == null ? null : valueToColor(prob, s.pairProbColorMap);
		}
		// Legend rows of the probability scale: one per band (discrete), or a single 0-100% bar (gradient)
		_probLegendEntries() {
			const cm = this._showPairAnnotations ? this._probRec()?.pairProbColorMap : null;
			if (!cm?.stops?.length) return [];
			const pct = v => parseFloat((v * 100).toPrecision(3)) + '%';
			if (cm.type !== 'discrete') return [{ gradient: cm.stops.map(st => ({ offset: Math.max(0, Math.min(1, st.value)) * 100, color: st.color })), from: '0%', to: '100%', rows: 2 }];
			let from = cm.min ?? 0;
			return cm.stops.map((st, k) => {
				const key = k === 0 && from <= 0 ? `<${pct(st.value)}` : `${pct(from).replace('%', '')}-${pct(st.value)}`;
				from = st.value;
				return { key, color: st.color, solid: true };
			});
		}
		_updateProbLegend() {
			const el = this._probLegend;
			if (!el) return;
			const rows = (this._noLegend || this._outlineMode || this._alnActive) ? [] : this._probLegendEntries();
			const html = rows.length ? `<h4>Pairing probability</h4>` + rows.map(({ key, color, gradient, from, to }) => gradient ? `<div class="rv-legend-gradient" style="min-width:120px;background:linear-gradient(to right,${gradient.map(g => `${escHtml(g.color)} ${g.offset.toFixed(1)}%`).join(',')})"></div><div class="rv-prob-legend-labels"><span>${from}</span><span>${to}</span></div>` : `<div class="rv-pal-entry"><span class="rv-pal-swatch" style="background:${escHtml(color)};border-color:${escHtml(color)};opacity:1"></span><span class="rv-pal-key">${escHtml(key)}</span></div>`).join('') : '';
			if (el._html !== html) el.innerHTML = el._html = html;
			el.style.display = rows.length ? 'block' : 'none';
		}
		// Load covariation data from .cov or .helixcov text onto the current structure.
		// Auto-detects the format: if the text contains RM_HELIX records it is treated
		// as a .helixcov file and routed to loadHelixCov(), otherwise it is parsed as a
		// standard .cov pair-annotation file.
		loadCov(covText) {
			if (!this._rna) throw new Error('No structure loaded - call load() first.');
			if (/^#\s+RM_HELIX\b/m.test(covText)) return this.loadHelixCov(covText);
			const pairs = parseCovFile(covText);
			// For Stockholm: keep the alignment-derived covRawPairs (synthetic pairs
			// covering all base-pairs with pairCanonPct). Only use .cov pairs for
			// E-value boxes, not for the canon toggle.
			if (!this._rna.pairCanonPct) {
				this._rna.covRawPairs = pairs;
			}
			// Show canon toggle whenever the structure has alignment-derived canonPct
			if (this._rna.pairCanonPct && this._chkCovCanon) {
				this._chkCovCanon.style.display = '';
			}
			// If % canonical pairs coloring was active, switch it off, the cov file
			// provides its own coloring via E-value boxes.
			if (this._covCanonMode) {
				this._covCanonMode = false;
				if (this._chkCovCanon) this._chkCovCanon.classList.remove('rv--active');
			}
			this._applyPairAnnotations(this._rna, pairs, 'cov', { isCov: true });
			this._rememberCov(covText);
			this._buildPairAnnotLegend(this._rna.pairAnnotColorMap, true);
			this._enablePairAnnotToggle();
			// Sync trimmed-index annotations back to _base so _rebuildCurrentLayout
			// always has the canonical unshifted source regardless of ssEnds state.
			this._syncBaseAnnotations();
			this._render();
		}
		// Load Leontis-Westhof base-pair types onto the current structure, from the output
		// of RNApolis' annotator or DSSR (CSV, JSON, extended dot-bracket or pair list).
		// Switches the pair-type display on. Returns a warning string ('' when none).
		loadPairTypes(text) {
			if (!this._rna) throw new Error('No structure loaded - call load() first.');
			const parsed = parseLwFile(text);
			const n = this._rna.n;
			const remapped = remapAnnotPairs(parsed, this._rna.positionLabels);
			const valid = remapped.filter(q => q.i >= 0 && q.j >= 0 && q.i < n && q.j < n);
			if (!valid.length)
				throw new Error(`None of the ${parsed.length} annotated pairs fall inside the loaded sequence (1-${n}). Residue numbers must match the sequence positions.`);
			this._rna.lwPairs = valid;
			this._showPairTypes = true;
			const chk = this._settingsPanel?.querySelector('.rv-set-pairtypes');
			if (chk) chk.checked = true;
			this._syncBaseAnnotations();
			this._render();
			const skipped = remapped.length - valid.length;
			return skipped ? `Warning: ${skipped} of ${remapped.length} annotated pairs are outside the structure and were skipped` : '';
		}
		// Apply pair annotations (alignment or drawn coordinates) to a layout, replacing previous
		// ones: pairs of nested helices become boxes (pairAnnotations + colour map), pseudoknot pairs become
		// coloured arcs / inset boxes (pseudoCovAnnotations). Throws if no pair matches the
		// structure. Returns {invalid}: number of pairs that are not in the structure.
		_applyPairAnnotations(layout, pairs, filename, { isCov = false } = {}) {
			this._clearCanonState(layout);
			const remapped = remapAnnotPairs(pairs, layout.positionLabels);
			const pkSet = this._buildPkSet(layout);
			const allStructPairs = getStructurePairSet(layout.structure || '');
			const nestedStructPairs = new Set([...allStructPairs].filter(k => !pkSet.has(k)));
			const nested = remapped.filter(({ i, j }) => nestedStructPairs.has(pairKey(i, j)));
			const pk = remapped.filter(({ i, j }) => pkSet.has(pairKey(i, j)));
			if (!nested.length && !pk.length) buildAnnotationArrays(remapped, allStructPairs, filename, layout.label); // Throws with proper message
			layout.pairAnnotations = null;
			layout.pairAnnotColorMap = null;
			layout.pseudoCovAnnotations = undefined;
			if (nested.length) {
				const { annotArr, pairAnnotColorMap } = buildAnnotationArrays(nested, nestedStructPairs, filename, layout.label);
				layout.pairAnnotations = annotArr;
				layout.pairAnnotColorMap = pairAnnotColorMap;
			}
			if (pk.length) {
				const pkColorMap = buildAnnotColorMapAuto(pk);
				layout.pseudoCovAnnotations = pk.map(({ i, j, category }) => ({
					i, j,
					color: pkColorMap ? (pkColorMap[category ?? ANNOT_MISSING_KEY] ?? ANNOT_DEFAULT_COLOR) : ANNOT_DEFAULT_COLOR,
				}));
			}
			layout.isCovAnnot = !!isCov;
			return { invalid: remapped.length - nested.length - pk.length };
		}
		// Apply one annotation file parsed by the upload panel / canvas drop to structure idx:
		// .cov / .helixcov with covariation semantics (loadCov), other files as pair annotations.
		// Returns a warning ('' when none).
		_applyAnnotFile(idx, { filename, rawText, pairs, isCov, isHelixCov, isLw, isDp }) {
			this._selectStructure(idx);
			if (isCov || isHelixCov) {
				this.loadCov(rawText);
				return '';
			}
			if (isLw) return this.loadPairTypes(rawText);
			if (isDp) {
				this.loadPairProbabilities(pairs);
				return '';
			}
			const { invalid } = this._applyPairAnnotations(this._rna, pairs, filename);
			this._syncBaseAnnotations();
			this._enablePairAnnotToggle();
			this._buildPairAnnotLegend(this._rna.pairAnnotColorMap, false);
			return invalid ? `Warning: "${filename}", ${invalid} pair${invalid > 1 ? 's' : ''} not in structure were skipped` : '';
		}
		// Snapshot of the loaded structures as load() configs, for re-loading with extra structures
		// (append) or new reactivity. Records give sequence / structure / alignment data, annotations
		// come from the trimmed-index base layout (unshifted even when SS ends are shown, real pair
		// colour map in % canonical mode), so a reload reproduces exactly what is loaded.
		_snapshotStructures() {
			return (this._structLayouts || []).map((l, i) => {
				const s = this._structures?.[i] || {};
				const b = l._base || l;
				return {
					...s,
					label: s.label || l.label,
					sequence: s.sequence || b.sequence || '',
					structure: s.structure || b.structure,
					layout: l._toggleState?.layoutAlgo || l._algo || s.layout,
					values: b.values ?? s.values,
					colorMap: b.colorMap ?? s.colorMap,
					pairAnnotations: b.pairAnnotations || s.pairAnnotations || null,
					pairAnnotColorMap: this._origPairAnnotColorMap(b) || s.pairAnnotColorMap || null,
					helixAnnotations: b.helixAnnotations || s.helixAnnotations || null,
					pseudoCovAnnotations: b.pseudoCovAnnotations || s.pseudoCovAnnotations || null,
					pseudoHelixCovAnnotations: b.pseudoHelixCovAnnotations || s.pseudoHelixCovAnnotations || null,
					isCovAnnot: b.isCovAnnot || s.isCovAnnot || false,
					ssConsFeatures: b.ssConsFeatures || s.ssConsFeatures || null,
					ssConsPkPairs: b.ssConsPkPairs || s.ssConsPkPairs || null,
				};
			});
		}
		// Make structure idx current immediately (no transition animation)
		_selectStructure(idx) {
			if (idx === this._currentStructIdx || !this._structLayouts?.[idx]) return;
			this.switchToStructure(idx);
			this._cancelAnimation(true);
		}
		_enablePairAnnotToggle() {
			if (this._constructorConfig?.showPairAnnotations === false) return;
			this._showPairAnnotations = true;
			this._chkPAnnot?.classList.add('rv--active');
		}
		// Load significant helix-level covariation from .helixcov text.
		// Draws a light-red bounding box around each significant helix.
		loadHelixCov(text) {
			if (!this._rna) throw new Error('No structure loaded - call load() first.');
			const helices = parseHelixCovFile(text).filter(h => h.significant);
			if (!helices.length) throw new Error('No significant helices found in .helixcov file.');
			const o2r = this._rna.positionLabels?.length ? colToRenderedMap(this._rna.positionLabels) :
				new Map(Array.from({ length: this._rna.n }, (_, i) => [i, i]));
			const n = this._rna.n;
			const _pairsArr = buildPairsArray(this._rna.structure || '');
			// Build a combined partner map: ssConsPkPairs first, then pseudoPairs, then main structure.
			// Later entries overwrite earlier ones, so main structure pairs always take priority
			// for positions shared between the main helix and ssConsPkPairs (e.g. xc/sc pairs).
			const _partnerMap = new Map();
			if (this._rna.ssConsPkPairs)
				for (const fps of Object.values(this._rna.ssConsPkPairs))
					for (const ps of fps) {
						_partnerMap.set(ps.i, ps.j);
						_partnerMap.set(ps.j, ps.i);
					}
			for (const ps of this._rna.pseudoPairs) {
				_partnerMap.set(ps.i, ps.j);
				_partnerMap.set(ps.j, ps.i);
			}
			for (let i = 0; i < this._rna.n; i++) {
				if (_pairsArr[i] >= 0) {
					_partnerMap.set(i, _pairsArr[i]);
				}
			}
			const helixAnnotations = helices.map(h => {
				// Collect all rendered positions in the 5' arm range
				const ri5All = [];
				for (let c = h.start5p; c <= h.end5p; c++)
					if (o2r.has(c)) ri5All.push(o2r.get(c));
				// Map each 5' position directly to its structural partner.
				// Do not filter by a 3' column range, for reversed helices (c > d)
				// the actual partners may extend beyond the reported range end.
				const hp = ri5All
					.filter(r => _partnerMap.has(r))
					.map(r => ({
						ri5: r,
						ri3: _partnerMap.get(r)
					}))
					.sort((a, b) => a.ri5 - b.ri5);
				if (!hp.length) return null;
				// Group consecutive pairs (ri5+1, ri3-1) into sub-helices
				const subHelices = [];
				let cur = [hp[0]];
				for (let i = 1; i < hp.length; i++) {
					const pv = cur[cur.length - 1],
						nxt = hp[i];
					if (nxt.ri5 === pv.ri5 + 1 && nxt.ri3 === pv.ri3 - 1) cur.push(nxt);
					else {
						subHelices.push(cur);
						cur = [nxt];
					}
				}
				subHelices.push(cur);
				// Split sub-helices into nested and pseudoknot pairs based on structure brackets
				const pkSet = this._buildPkSet(this._rna);
				const nestedSubs = [],
					pkPairs = [];
				for (const sh of subHelices) {
					const nPos5p = [],
						nPos3p = [];
					for (let k = 0; k < sh.length; k++) {
						if (pkSet.has(pairKey(sh[k].ri5, sh[k].ri3)))
							pkPairs.push({
								i: sh[k].ri5,
								j: sh[k].ri3
							});
						else {
							nPos5p.push(sh[k].ri5);
							nPos3p.push(sh[k].ri3);
						}
					}
					if (nPos5p.length) nestedSubs.push({
						pos5p: nPos5p,
						pos3p: nPos3p
					});
				}
				return {
					nestedSubs,
					pkPairs,
					evalue: h.evalue,
					pvalue: h.pvalue
				};
			}).filter(a => a?.nestedSubs?.length > 0 || a?.pkPairs?.length > 0);
			if (!helixAnnotations.length) throw new Error('No significant helix positions could be mapped to the current structure.');
			this._rna.helixAnnotations = helixAnnotations
				.map(a => ({
					subHelices: a.nestedSubs,
					pkPairs: a.pkPairs,
					evalue: a.evalue,
					pvalue: a.pvalue
				}));
			const pkGlowPairs = helixAnnotations.flatMap(a => a.pkPairs);
			if (pkGlowPairs.length) this._rna.pseudoHelixCovAnnotations = pkGlowPairs;
			this._rna.isCovAnnot = true;
			this._rememberCov(text);
			this._enablePairAnnotToggle();
			this._buildPairAnnotLegend(this._rna.pairAnnotColorMap, true);
			// Sync trimmed-index annotations back to _base so _rebuildCurrentLayout
			// always has the canonical unshifted source regardless of ssEnds state.
			this._syncBaseAnnotations();
			this._render();
		}
		// Covariation texts applied since the last load, with their structure, for reset()
		_rememberCov(text) {
			this._lastCovTexts = [...(this._lastCovTexts || []), { idx: this._currentStructIdx, text }];
		}
		// Fit the structure to fill the canvas
		fit() {
			if (!this._rna) return;
			const pw = this._canvas.clientWidth,
				ph = this._canvas.clientHeight;
			// Canvas not yet laid out, retry on next frame
			if (!pw || !ph) {
				requestAnimationFrame(() => this.fit());
				return;
			}
			const {
				coords,
				n
			} = this._rna;
			let minX = Infinity,
				minY = Infinity,
				maxX = -Infinity,
				maxY = -Infinity;
			for (let i = 0; i < n; i++) {
				minX = Math.min(minX, coords[i].x);
				minY = Math.min(minY, coords[i].y);
				maxX = Math.max(maxX, coords[i].x);
				maxY = Math.max(maxY, coords[i].y);
			}
			const pad = 50;
			const sx = (pw - 2 * pad) / (maxX - minX + BASE_PAIR_DISTANCE);
			const sy = (ph - 2 * pad) / (maxY - minY + BASE_PAIR_DISTANCE);
			this._vscale = Math.min(sx, sy, 2);
			this._vx = pw / 2 - this._vscale * ((minX + maxX) / 2);
			this._vy = ph / 2 - this._vscale * ((minY + maxY) / 2);
			this._applyTransform();
		}
		// Reset layout to the initial radiate drawing
		reset() {
			if (!this._lastConfig) return;
			const savedIdx = this._currentStructIdx;
			const savedCovs = this._lastCovTexts ?? [];
			// Outline domains live on the structure records, which load() rebuilds: carry them over
			const savedDomains = (this._structures || []).map(s => s.outlineDomains ? s.outlineDomains.map(d => this._copyOutlineDomain(d)) : null);
			const savedProbs = (this._structures || []).map(s => s.pairProbabilities ? { pairProbabilities: s.pairProbabilities, pairProbColorMap: s.pairProbColorMap } : null);
			this._outlinePick = null;
			// Rebuild from the structure records already parsed (keeps the tab order) and give every
			// structure the layout algorithm it is currently drawn with, so a user's NAView/Radiate
			// choice survives the reset like the other toggles do
			const base = this._lastConfig;
			const algoOf = i => this._structLayouts?.[i]?._toggleState?.layoutAlgo || this._structLayouts?.[i]?._algo || null;
			if (Array.isArray(base.structures) && base.structures.length) {
				this._initStructures({ ...base, structures: base.structures.map((s, i) => ({ ...s, layout: algoOf(i) || s.layout })) });
			} else {
				this.load(base);
			}
			this._structures.forEach((s, i) => { if (savedDomains[i]) s.outlineDomains = savedDomains[i]; });
			this._structures.forEach((s, i) => { if (savedProbs[i]) Object.assign(s, savedProbs[i]); });
			// Re-apply annotations loaded via loadCov() (not captured in _lastConfig) to their structure
			for (const { idx, text } of savedCovs) {
				this._selectStructure(idx);
				try { this.loadCov(text); } catch (e) { console.warn('reset: covariation not re-applied:', e.message); }
			}
			this._selectStructure(savedIdx >= 0 && savedIdx < this._structLayouts.length ? savedIdx : 0);
			if (this._outlineMode) this._outlineChanged();
			this.fit();
		}
		// Show or hide base-position index labels
		setShowIndices(val) {
			this._showIndices = !!val;
			if (this._chkIndices) this._chkIndices.classList.toggle('rv--active', this._showIndices);
			this._render();
		}
		// Show or hide color-map coloring on bases
		setShowColors(val) {
			this._showColors = !!val;
			if (this._chkColors) this._chkColors.classList.toggle('rv--active', this._showColors);
			this._updateLegendVisibility();
			this._render();
		}
		// Toggle pair-annotation boxes and their legend on/off
		setShowPairAnnotations(val) {
			this._showPairAnnotations = !!val;
			if (this._chkPAnnot) this._chkPAnnot.classList.toggle('rv--active', this._showPairAnnotations);
			this._buildPairAnnotLegend(this._rna?.pairAnnotColorMap, this._rna?.isCovAnnot);
			this._render();
		}
		// Toggle SS_cons annotations (R3D) on or off
		// Toggle inset panels visibility (Stockholm PK/R3D structures)
		setShowInsets(val) {
			this._showR3dInsets = !!val;
			if (this._chkR3dInsets) this._chkR3dInsets.classList.toggle('rv--active', this._showR3dInsets);
			if (!this._alnActive) this._render();
		}
		// Toggle annotation labels/lines visibility (Stockholm PK/R3D structures)
		setShowLabels(val) {
			this._showR3dLabels = !!val;
			if (this._chkR3dLabels) this._chkR3dLabels.classList.toggle('rv--active', this._showR3dLabels);
			if (!this._alnActive) this._render();
		}
		// Toggle display of trimmed single-stranded 5'/3' end bases on or off.
		// Has no effect if the current structure has no trimmed ss ends.
		setShowSsEnds(val) {
			const show = !!val;
			if (show === this._showSsEnds) return;
			this._showSsEnds = show;
			if (this._chkSsEnds) this._chkSsEnds.classList.toggle('rv--active', this._showSsEnds);
			this._rebuildCurrentLayout();
		}
		// Turn sequence weighting of the consensus (R2R GSC/PB weights) on or off. Only Stockholm
		// structures have a weighted variant, so the flag is kept but has no visible effect otherwise.
		setWeighting(val) {
			const on = !!val;
			if (on === this._useWeighting) return;
			this._useWeighting = on;
			if (this._chkWeight) this._chkWeight.classList.toggle('rv--active', on);
			this._updateWeightTitle();
			if (this._structures?.[this._currentStructIdx]?._rVar) this._applyWeighting();
		}
		getWeighting() { return this._useWeighting; }
		// Switch the layout algorithm and re-renders the current structure if one is loaded
		setLayoutAlgorithm(algo) {
			const valid = ['auto', ..._LAYOUT_ALGOS];
			if (!valid.includes(algo)) throw new Error(`Unknown layout algorithm "${algo}". Use: ${valid.join(', ')}`);
			this._layoutAlgo = algo;
			this._syncLayoutBtn(algo === 'auto' ? (this._rna?._algo || 'radiate') : algo);
			if (!this._rna || !this._lastConfig) return;
			// Re-layout every structure in place: annotations, toggles and the current structure stay
			this._cancelAnimation(true);
			const n = this._structLayouts?.length || 0;
			for (let i = 0; i < n; i++) this._relayoutStructure(i);
			this._rna = n ? this._structLayouts[this._currentStructIdx] : (this._relayoutStructure(-1) || this._rna);
			this._refreshView();
		}
		// Returns a discrete SHAPE-reactivity colormap that adapts to the current
		// theme: the unreactive band is black on light backgrounds, white on dark.
		// 0 to 0.3: unreactive (black / white)
		// 0.3 to 0.7: moderately reactive (yellow)
		// 0.7 and above: reactive (red)
		_getDefaultShapeColorMap() {
			const bg = getComputedStyle(this._root).getPropertyValue('--rv-bg').trim() || '#ffffff';
			const dark = this._colorLuminance(bg) < 0.4;
			return {
				type: 'discrete',
				min: 0,
				nanColor: '#999999',
				stops: [{
					value: 0.3,
					color: dark ? '#e0e0e0' : '#111111'
				}, {
					value: 0.7,
					color: '#f5c518'
				}, {
					value: 1.0,
					color: '#cc0000'
				}, ],
			};
		}
		// Relative luminance of a hex color (0 = black, 1 = white).
		// Returns true if at least 15% of bases are within the current canvas viewport
		_colorLuminance(hex) {
			const h = hex.replace(/^#/, '');
			if (h.length < 6) return 0.5;
			const [r, g, b] = [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		}
		// Toggle toolbar position between 'top' and 'left'
		_toggleToolbarPos() {
			const next = this._toolbarPos === 'left' ? 'top' : 'left';
			this._toolbarPos = next;
			this._root.className = this._root.className.replace(/\brv--toolbar-\w+\b/g, '').trim();
			if (next !== 'top') this._root.classList.add(`rv--toolbar-${next}`);
			this._fitToolbar();
			if (this._toolbarPosBtn) this._toolbarPosBtn.title = next === 'left' ? 'Move toolbar to top' : 'Move toolbar to left';
		}
		// Make a panel draggable from its header. Uses Pointer Events + setPointerCapture
		// so drag works regardless of which child element is clicked.
		_makeDraggable(panel) {
			const handle = panel.querySelector('.rv-drag-handle') || panel.querySelector('.rv-upload-hdr');
			if (!handle) return;
			let sx, sy, sl, st, active = false;
			// Blocks the browser's native text-drag which races with our handler
			handle.addEventListener('dragstart', e => e.preventDefault());
			handle.addEventListener('pointerdown', e => {
				if (e.button !== 0 || e.target.closest('button')) return;
				e.preventDefault();
				// First drag, convert CSS transform centering, explicit left/top
				if (!panel.dataset.dragged) {
					const pr = (panel.offsetParent || document.body).getBoundingClientRect();
					const cr = panel.getBoundingClientRect();
					panel.style.transform = 'none';
					panel.style.left = (cr.left - pr.left) + 'px';
					panel.style.top = (cr.top - pr.top) + 'px';
					panel.dataset.dragged = '1';
				}
				sx = e.clientX;
				sy = e.clientY;
				sl = parseFloat(panel.style.left);
				st = parseFloat(panel.style.top);
				active = true;
				// Capture ensures pointermove fires here even when pointer leaves handle
				handle.setPointerCapture(e.pointerId);
			});
			handle.addEventListener('pointermove', e => {
				if (!active) return;
				const par = panel.offsetParent || document.body;
				panel.style.left = Math.max(0, Math.min(par.clientWidth - panel.offsetWidth, sl + e.clientX - sx)) + 'px';
				panel.style.top = Math.max(0, Math.min(par.clientHeight - panel.offsetHeight, st + e.clientY - sy)) + 'px';
			});
			handle.addEventListener('pointerup', () => {
				active = false;
			});
			handle.addEventListener('pointercancel', () => {
				active = false;
			});
		}
		// Render pseudoknots for Stockholm structures using R3D-style arcs + mini helix panels.
		// Returns an array of stem descriptors for panel layout.
		// Shared Stockholm rendering helpers
		// These are used by both _render() (main structure) and _renderPkStockholm() (insets)
		// so any change to bond length, glow, layer order etc. only needs to happen once.

		// White eraser circle that sits behind a base letter
		// Builds a Set of pairKey strings for all pseudoknot pairs in the current structure,
		// including both pseudoPairs and ssConsPkPairs (R3D annotations).
		_buildPkSet(rna) {
			const pkSet = new Set((rna.pseudoPairs || []).map(ps => pairKey(ps.i, ps.j)));
			if (rna.ssConsPkPairs)
				for (const fps of Object.values(rna.ssConsPkPairs))
					for (const ps of fps) pkSet.add(pairKey(ps.i, ps.j));
			return pkSet;
		}
		// Syncs annotation data from this._rna back onto _base (the unshifted canonical layout),
		// subtracting the ssEnds trimS offset so _base always holds trimmed-index coords.
		// Called after loadCov() and loadHelixCov() when ssEnds trimming is active.
		_syncBaseAnnotations() {
			const _layout = this._structLayouts[this._currentStructIdx];
			const _base = _layout?._base;
			if (!_base || _base === _layout) return;
			const d = -(_layout._shift || 0); // Offset the live layout was built with
			_base.pairAnnotations = shiftIdx(this._rna.pairAnnotations, d) || _base.pairAnnotations;
			_base.pairAnnotColorMap = this._origPairAnnotColorMap(this._rna) || _base.pairAnnotColorMap;
			_base.helixAnnotations = shiftHelixAnnots(this._rna.helixAnnotations, d) || _base.helixAnnotations;
			_base.pseudoHelixCovAnnotations = shiftIdx(this._rna.pseudoHelixCovAnnotations, d) || _base.pseudoHelixCovAnnotations;
			_base.pseudoCovAnnotations = shiftIdx(this._rna.pseudoCovAnnotations, d) || _base.pseudoCovAnnotations;
			_base.isCovAnnot = this._rna.isCovAnnot;
			_base.covRawPairs = this._rna.covRawPairs || _base.covRawPairs;
			_base.lwPairs = shiftIdx(this._rna.lwPairs, d) || _base.lwPairs;
			// pairCanonPct is not synced: it lives on the structure record (s / s.ssEnds)
		}
		// Returns true if b1/b2 form a canonical Watson-Crick or wobble pair
		_isCanonPair(b1, b2) {
			const a = b1.toUpperCase(),
				b = b2.toUpperCase();
			return (a === 'G' && b === 'C') || (a === 'C' && b === 'G') ||
				(a === 'A' && b === 'U') || (a === 'U' && b === 'A') ||
				(a === 'A' && b === 'T') || (a === 'T' && b === 'A') ||
				(a === 'G' && b === 'U') || (a === 'U' && b === 'G') ||
				(a === 'G' && b === 'T') || (a === 'T' && b === 'G');
		}

		// Copies all runtime annotation properties from one layout object to another.
		// Used when recomputing coordinates (layout switch, reset) to avoid losing
		// annotations that were loaded post-layout via loadCov() or drag-drop.
		_copyLayoutAnnotations(src, dst) {
			const props = [
				'helixAnnotations', 'isCovAnnot', 'pseudoCovAnnotations',
				'pseudoHelixCovAnnotations', 'ssConsFeatures', 'ssConsPkPairs', 'ssEnds',
				'covRawPairs', 'pairCanonPct', '_canonAnnotations', '_canonPkAnnotations', 'lwPairs',
				'hinges',
				'_savedPairAnnotColorMap',
			];
			for (const p of props)
				if (src[p]) dst[p] = src[p];
			// pairAnnotColorMap and pairAnnotations are passed directly to _computeLayout,
			// but covRawPairs/_savedPairAnnotColorMap are runtime-only, copy them here.
		}

		// Creates an SVG line element. cls is optional. Does not append it.
		_mkSvgLine(x1, y1, x2, y2, cls) {
			const l = document.createElementNS(NS, 'line');
			l.setAttribute('x1', x1);
			l.setAttribute('y1', y1);
			l.setAttribute('x2', x2);
			l.setAttribute('y2', y2);
			if (cls) l.setAttribute('class', cls);
			return l;
		}

		_mkEraserCircle(cx, cy, baseR, bgColor) {
			const er = document.createElementNS(NS, 'circle');
			er.setAttribute('cx', cx);
			er.setAttribute('cy', cy);
			er.setAttribute('r', baseR * 1.5);
			er.style.cssText = `fill:${bgColor};stroke:none`;
			return er;
		}

		// Base letter (text) or fill circle for a Stockholm base
		_mkBaseElement(cx, cy, bd, baseR, bsW) {
			if (bd.letter !== null && bd.letter !== undefined) {
				const t = document.createElementNS(NS, 'text');
				t.setAttribute('x', cx);
				t.setAttribute('y', cy);
				t.setAttribute('dy', '0.35em');
				t.setAttribute('text-anchor', 'middle');
				t.style.cssText = `font-size:${baseR * 3}px;font-family:monospace;font-weight:bold;fill:${bd.textColor || '#1f2328'}`;
				t.textContent = bd.letter;
				return t;
			} else if (bd.fillColor) {
				const c = document.createElementNS(NS, 'circle');
				c.setAttribute('cx', cx);
				c.setAttribute('cy', cy);
				c.setAttribute('r', baseR);
				c.style.cssText = `fill:${bd.fillColor};stroke:${bd.strokeColor || '#111111'};stroke-width:${bsW}`;
				return c;
			}
			return null;
		}

		// Stockholm bond between two base centres at (x1,y1) and (x2,y2).
		// Returns an array of SVG elements (line and/or dot).
		// Shortens the line by `shrinkEach` on each end to avoid overlapping eraser circles.
		_mkStockholmBond(x1, y1, x2, y2, b1, b2, baseR, dotR, canonPct = null) {
			// If canonPct (% canonical pairs across alignment) is provided, use it.
			// Otherwise fall back to consensus nucleotide comparison.
			const isCanon = canonPct !== null ? canonPct > 50 : this._isCanonPair(b1, b2);
			const mkL = (ax, ay, bx, by) => this._mkSvgLine(ax, ay, bx, by, 'rv-basepair');
			const mkDot = (cx, cy, cls = 'rv-bp-noncanon') => {
				const c = document.createElementNS(NS, 'circle');
				c.setAttribute('class', cls);
				c.setAttribute('cx', cx);
				c.setAttribute('cy', cy);
				c.setAttribute('r', dotR);
				return c;
			};
			const len = Math.hypot(x2 - x1, y2 - y1) || 1;
			const shrink = baseR * 1.44 / len;
			const dx = x2 - x1,
				dy = y2 - y1;
			const sx1 = x1 + dx * shrink,
				sy1 = y1 + dy * shrink;
			const sx2 = x2 - dx * shrink,
				sy2 = y2 - dy * shrink;
			const mx = (x1 + x2) / 2,
				my = (y1 + y2) / 2;
			if (!isCanon) return [mkDot(mx, my)];
			if (len * (1 - 2 * shrink) <= 0) return []; // Too short to draw
			return [mkL(sx1, sy1, sx2, sy2)];
		}

		// Leontis-Westhof pair symbol(s) for the bond between two base centres.
		// Edge -> shape: W = circle, H = square, S = triangle. cis = filled, trans = hollow.
		// Symmetric pairs (cWW, tHH, ...) get one symbol at the midpoint; asymmetric ones
		// (cWS, tHW, ...) get one symbol per edge, each on its own nucleotide's side.
		_mkLwSymbol(x1, y1, x2, y2, lw, baseR) {
			const sz = Math.max(5, baseR * 0.95);
			const cls = 'rv-lw ' + (lw[0] === 'c' ? 'rv-lw-cis' : 'rv-lw-trans');
			const ang = Math.atan2(y2 - y1, x2 - x1);
			const deg = ang * 180 / Math.PI;
			const mk = (cx, cy, edge, rot) => {
				let el;
				if (edge === 'W') {
					el = document.createElementNS(NS, 'circle');
					el.setAttribute('cx', cx);
					el.setAttribute('cy', cy);
					el.setAttribute('r', sz / 2);
				} else if (edge === 'H') {
					el = document.createElementNS(NS, 'rect');
					el.setAttribute('x', cx - sz / 2);
					el.setAttribute('y', cy - sz / 2);
					el.setAttribute('width', sz);
					el.setAttribute('height', sz);
					el.setAttribute('transform', `rotate(${deg},${cx},${cy})`);
				} else {
					// Equilateral triangle, apex along the bond axis
					const r = sz * 0.62;
					el = document.createElementNS(NS, 'polygon');
					el.setAttribute('points', [0, 120, 240]
						.map(a => {
							const t = ang + rot + a * Math.PI / 180;
							return `${cx + r * Math.cos(t)},${cy + r * Math.sin(t)}`;
						}).join(' '));
				}
				el.setAttribute('class', cls);
				return el;
			};
			const mx = (x1 + x2) / 2,
				my = (y1 + y2) / 2;
			if (lw[1] === lw[2]) return [mk(mx, my, lw[1], 0)];
			const off = sz * 0.58,
				ux = Math.cos(ang),
				uy = Math.sin(ang);
			return [mk(mx - ux * off, my - uy * off, lw[1], Math.PI), mk(mx + ux * off, my + uy * off, lw[2], 0)];
		}
		// Pair-annotation rectangle centred between two base positions.
		// Works for any angle, used in both main structure and insets.
		_mkPairAnnotRect(x1, y1, x2, y2, color, opa, sw, pad, baseR) {
			const dist = Math.hypot(x2 - x1, y2 - y1);
			const w = dist + pad * 2;
			const h = pad * 2;
			const mx = (x1 + x2) / 2,
				my = (y1 + y2) / 2;
			const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
			const rect = document.createElementNS(NS, 'rect');
			rect.setAttribute('x', mx - w / 2);
			rect.setAttribute('y', my - h / 2);
			rect.setAttribute('width', w);
			rect.setAttribute('height', h);
			rect.setAttribute('rx', baseR * 0.6);
			rect.style.fill = color;
			rect.style.fillOpacity = String(opa);
			rect.style.stroke = color;
			rect.style.strokeWidth = String(sw);
			rect.style.strokeOpacity = String(Math.min(1, opa * 2.5));
			rect.setAttribute('transform', `rotate(${angle},${mx},${my})`);
			return rect;
		}

		// Display label of each pseudoknot stem in insets / arcs: the SS_cons_* pair feature it comes
		// from, else the SS_cons_* feature covering it (5' arm first), else PK1, PK2, ...
		_pkStemLabels(stems, featureName = null) {
			if (featureName) return stems.map(() => featureName);
			const posToName = new Map();
			for (const [name, positions] of Object.entries(this._rna.ssConsFeatures || {}))
				for (const p of positions) posToName.set(p, name);
			return stems.map((stem, si) => {
				for (const p of stem.map(ps => ps.i)) if (posToName.has(p)) return posToName.get(p);
				for (const p of stem.map(ps => ps.j)) if (posToName.has(p)) return posToName.get(p);
				return `PK${si + 1}`;
			});
		}
		// SVG-export inset panels: one panel per distinct name, stacking every stem that carries it
		// (an SS_cons_* feature can be split into hundreds of 1 to 2 bp pieces sharing one name).
		// Stems come from the pseudoknot pairs (named as on screen) and the SS_cons_* pair features,
		// in first-seen order. [{label, stems}]
		_insetGroups() {
			const byName = new Map();
			const add = (label, stems) => {
				if (!byName.has(label)) byName.set(label, []);
				byName.get(label).push(...stems);
			};
			if (this._rna.pseudoPairs?.length) {
				const stems = groupPkStems(this._rna.pseudoPairs, this._rna.pairs, _INSET_MAX_BULGE);
				const labels = this._pkStemLabels(stems);
				stems.forEach((stem, si) => add(labels[si], [stem]));
			}
			for (const [fn, featPairs] of Object.entries(this._rna.ssConsPkPairs || {}))
				if (featPairs.length) add(fn.replace(/^SS_cons_/, ''), groupPkStems(featPairs, this._rna.pairs, _INSET_MAX_BULGE));
			return [...byName].map(([label, stems]) => ({ label, stems }));
		}
		// Pair-annotation, covariation and % canonical boxes of one inset panel (same for screen and
		// SVG export). allPairs holds the panel's pairs, inPairs maps a position to its partner within the panel.
		// An annotation given by one position (or matching only one end) uses that base's panel pair.
		// Returns [{i, j, color, opacity, strokeWidth, padding}] (undefined means the default style).
		_insetAnnotBoxes(allPairs, inPairs) {
			const boxes = [];
			if (!this._showPairAnnotations) return boxes;
			const has = (a, b) => allPairs.some(p => (p.i === a && p.j === b) || (p.i === b && p.j === a));
			for (const ann of (this._rna.pairAnnotations || [])) {
				let ai = ann.i, aj = ann.j;
				if (ai != null && aj != null) {
					if (!has(ai, aj)) {
						if (inPairs[ai] != null) aj = inPairs[ai];
						else if (inPairs[aj] != null) ai = inPairs[aj];
						else continue;
					}
				} else if (ai != null) {
					aj = inPairs[ai];
					if (aj == null) continue;
				} else if (aj != null) {
					ai = inPairs[aj];
					if (ai == null) continue;
				} else continue;
				let color = ann.color;
				if (!color && ann.key != null) color = this._rna.pairAnnotColorMap?.find(e => e.key === ann.key)?.color;
				boxes.push({ i: ai, j: aj, color: color || '#ffffff', opacity: ann.opacity, strokeWidth: ann.strokeWidth, padding: ann.padding });
			}
			for (const { i, j, color } of (this._rna.pseudoCovAnnotations || []))
				if (has(i, j)) boxes.push({ i, j, color });
			if (this._covCanonMode)
				for (const ann of [...(this._rna._canonAnnotations || []), ...(this._rna._canonPkAnnotations || [])])
					if (inPairs[ann.i] != null && inPairs[ann.j] != null) boxes.push({ i: ann.i, j: ann.j, color: ann.color });
			return boxes;
		}
		_renderPkStockholm(gLines, gLabels, coords, n, pseudoPairs, pairs, sequence, cs, skipArcs = false, featureName = null, stemIdxOffset = 0) {
			if (!pseudoPairs?.length || !this._pkPanelsEl) return 0;

			// Group pseudoknot pairs into stems (bulged bases stay in the stem as one-sided rows)
			const stems = groupPkStems(pseudoPairs, pairs, _INSET_MAX_BULGE);

			// R3D coverage (positions already labelled by an SS_cons_* feature are not labelled again)
			const r3dPosToName = new Map(); // Residue index to R3D feature name
			for (const [name, positions] of Object.entries(this._rna.ssConsFeatures || {}))
				for (const p of positions) r3dPosToName.set(p, name);
			// Display label of each stem (same names as the inset panels and the SVG export)
			const stemLabels = this._pkStemLabels(stems, featureName);

			// R3D-style arcs on main structure (non-skip path)
			stems.forEach((stem, si) => {
				const label = stemLabels[si];
				const label2 = label + "'";
				const r3dOn = this._showR3dInsets !== false;
				const pos5 = stem.filter(p => !p.bulge).map(p => p.i).filter(p => !r3dOn || !r3dPosToName.has(p));
				const pos3 = stem.filter(p => !p.bulge).map(p => p.j).filter(p => !r3dOn || !r3dPosToName.has(p));
				if (!skipArcs) {
					if (pos5.length) this._renderSsConsAnnotations(gLines, gLabels, coords, n, {
						[label]: pos5
					}, pairs, pseudoPairs, cs);
					if (pos3.length) this._renderSsConsAnnotations(gLines, gLabels, coords, n, {
						[label2]: pos3
					}, pairs, pseudoPairs, cs);
				}
			});

			// CSS vars 
			const baseR = 11; // Fixed in insets, not affected by the base size settings slider
			const bpW = parseFloat(cs.getPropertyValue('--rv-basepair-width')) || 2.2;
			const bbW = parseFloat(cs.getPropertyValue('--rv-backbone-width')) || 2;
			const bbCol = cs.getPropertyValue('--rv-backbone').trim() || '#1f2328';
			const bpCol = cs.getPropertyValue('--rv-basepair').trim() || '#1f2328';
			const dotR = parseFloat(cs.getPropertyValue('--rv-noncanon-dot-r')) || 4.5;
			const bgCol = cs.getPropertyValue('--rv-bg').trim() || '#ffffff';
			const pkColor = cs.getPropertyValue('--rv-pseudopair').trim() || '#1f2328';
			const helixColor = cs.getPropertyValue('--rv-helix-annot-color').trim() || '#aff0a8';
			const pAnnotOpa = parseFloat(cs.getPropertyValue('--rv-pair-annot-opacity')) || 0.5;
			const pAnnotSW = parseFloat(cs.getPropertyValue('--rv-pair-annot-stroke-width')) || 1.5;
			const pAnnotPad = parseFloat(cs.getPropertyValue('--rv-pair-annot-padding')) || 5;
			const bsW = parseFloat(cs.getPropertyValue('--rv-base-stroke-width')) || 2;

			// Panel geometry
			const colSep = baseR * 6;
			const rowStep = baseR * 3.5;
			const _helixPadCS = baseR * 1.7; // Inset helix pad is fixed, not controlled by settings slider
			const _annPadInset = _helixPadCS * 1.35; // Helix box padding used in insets
			const col5x = _annPadInset + baseR * 0.5; // Shift right so box doesn't clip left edge
			const col3x = col5x + colSep;
			const svgW = col3x + _annPadInset + baseR * 0.5; // Enough room on right side too
			// Vertical padding: equal top and bottom
			// vPad must be at least annPad so the helix box isn't clipped at top/bottom
			const vPad = _annPadInset + baseR * 0.5;

			// When featureName is set (ssConsPkPairs call), all stems belong to the same
			// named feature and go into one panel with a gap between runs.
			// When featureName is null (pseudoPairs call), one panel per stem as before.
			const stemGroups = featureName ? [stems.map((stem, si) => ({
					stem,
					si
				}))] // All stems in one group
				:
				stems.map((stem, si) => [{
					stem,
					si
				}]); // One stem per group

			const betweenStemGap = rowStep * 0.8;

			stemGroups.forEach(group => {
				if (this._keepInsets) return; // Panels kept from the previous render (see _render)
				// Build combined inCoords / inPairs for all stems in this group
				const inCoords = {};
				const inPairs = {};
				let curY = vPad;
				group.forEach(({
					stem
				}, runIdx) => {
					stem.forEach((ps, k) => {
						if (ps.i >= 0) inCoords[ps.i] = { x: col5x, y: curY + k * rowStep };
						if (ps.j >= 0) inCoords[ps.j] = { x: col3x, y: curY + k * rowStep };
						if (ps.i >= 0 && ps.j >= 0) { inPairs[ps.i] = ps.j; inPairs[ps.j] = ps.i; }
					});
					curY += stem.length * rowStep + (runIdx < group.length - 1 ? betweenStemGap : 0);
				});
				const svgH = curY - rowStep + baseR * 2 + baseR * 0.8;
				const label = stemLabels[group[0].si];
				const si = group[0].si; // Representative si for this group

				const panel = document.createElement('div');
				panel.className = 'rv-pk-panel';
				panel.setAttribute('data-pk', si + stemIdxOffset);
				const _cw = this._canvas?.clientWidth || 0;
				const _pw = _cw > 0 ? Math.round(_cw / 17.5) : 120;
				panel.style.width = _pw + 'px';

				const h4 = document.createElement('h4');
				h4.textContent = label;
				panel.appendChild(h4);

				const svg = document.createElementNS(NS, 'svg');
				svg.setAttribute('viewBox', `0 0 ${svgW} ${svgH}`);
				svg.setAttribute('width', _pw);
				svg.setAttribute('height', Math.round(svgH * _pw / svgW));
				svg.style.cssText = 'display:block';

				const style = document.createElementNS(NS, 'style');
				style.textContent = [
					`.rv-basepair{stroke:${bpCol};stroke-width:${bpW};fill:none;stroke-linecap:round}`,
					`.rv-bp-dot{fill:${bpCol};stroke:none}`,
					`.rv-bp-noncanon{fill:${bpCol};stroke:none}`,
					`.rv-lw{stroke:${bpCol};stroke-width:${bpW};stroke-linejoin:round}`,
					`.rv-lw-cis{fill:${bpCol}}`,
					`.rv-lw-trans{fill:${bgCol}}`,
					`.rv-lw-extra{stroke:${bpCol};stroke-width:1.4;fill:none;stroke-dasharray:4 3;opacity:.8}`,
				].join('');
				svg.appendChild(style);

				// SVG layer groups, in order from bottom to top:
				// backbone, eraser circles, helix boxes, pair annotation boxes, bases, bonds
				const ins_bb = document.createElementNS(NS, 'g'); // Backbone
				const ins_era = document.createElementNS(NS, 'g'); // White eraser circles
				const ins_hbox = document.createElementNS(NS, 'g'); // Helix annotation boxes
				const ins_abox = document.createElementNS(NS, 'g'); // Pair annotation boxes
				const ins_base = document.createElementNS(NS, 'g'); // Base letters / fill circles
				const ins_bp = document.createElementNS(NS, 'g'); // Bonds (base-pair lines), topmost
				svg.append(ins_bb, ins_era, ins_hbox, ins_abox, ins_base, ins_bp);

				// Rendering order:
				// 1. backbone
				// 2. eraser circles (white, behind everything else)
				// 3. helix annotation boxes
				// 4. pair annotation boxes
				// 5. bases (letters / fill circles)
				// 6. bonds (base-pair lines), on top so they aren't hidden by annotation boxes

				// All pairs in this panel (across all runs)
				const allPairs = group.flatMap(({
					stem
				}) => stem);

				// Backbone (one line per run, not spanning gaps)
				group.forEach(({
					stem
				}) => {
					if (stem.length < 2) return;
					const y0 = (inCoords[stem[0].i] || inCoords[stem[0].j]).y;
					const yN = (inCoords[stem[stem.length - 1].i] || inCoords[stem[stem.length - 1].j]).y;
					[col5x, col3x].forEach(cx => {
						const l = document.createElementNS(NS, 'line');
						l.setAttribute('x1', cx);
						l.setAttribute('y1', y0);
						l.setAttribute('x2', cx);
						l.setAttribute('y2', yN);
						l.style.cssText = `stroke:${bbCol};stroke-width:${bbW};stroke-linecap:round`;
						ins_bb.appendChild(l);
					});
				});

				// White eraser circles
				allPairs.forEach(ps => {
					[ps.i, ps.j].forEach(ri => {
						const bd = this._rna.baseDisplay?.[ri];
						if (!bd || bd.skip) return;
						const cx = ri === ps.i ? col5x : col3x;
						const ry = inCoords[ri].y;
						if (bd.letter !== null && bd.letter !== undefined)
							ins_era.appendChild(this._mkEraserCircle(cx, ry, baseR, bgCol));
					});
				});

				// Helix annotation box
				if (this._showPairAnnotations && !this._covCanonMode && this._rna.helixAnnotations?.length) {
					for (const ann of this._rna.helixAnnotations) {
						const hasPair = (ann.subHelices || []).some(sh =>
								sh.pos5p.some(ri => allPairs.some(p => p.i === ri || p.j === ri)) ||
								sh.pos3p.some(ri => allPairs.some(p => p.i === ri || p.j === ri))) ||
							(ann.pkPairs || []).some(pk => allPairs.some(p =>
								(p.i === pk.i && p.j === pk.j) || (p.i === pk.j && p.j === pk.i)));
						if (!hasPair) continue;
						const annPad = ann.padding != null ? ann.padding * 1.35 : _annPadInset;
						group.forEach(({
							stem: runStem
						}) => {
							const inRun = runStem.filter(p =>
								(ann.subHelices || []).some(sh => sh.pos5p.includes(p.i) || sh.pos3p.includes(p.j)) ||
								(ann.pkPairs || []).some(pk => (pk.i === p.i && pk.j === p.j) || (pk.i === p.j && pk.j === p.i)));
							if (!inRun.length) return;
							const yVals = inRun.map(p => (inCoords[p.i] || inCoords[p.j]).y);
							const yTop = Math.min(...yVals) - annPad;
							const yBot = Math.max(...yVals) + annPad;
							const bw = (col3x - col5x) + annPad * 2;
							const bh = yBot - yTop;
							const rx = Math.min(baseR * 0.6, bw / 2, bh / 2);
							const rect = document.createElementNS(NS, 'rect');
							rect.setAttribute('x', col5x - annPad);
							rect.setAttribute('y', yTop);
							rect.setAttribute('width', bw);
							rect.setAttribute('height', bh);
							rect.setAttribute('rx', rx);
							rect.setAttribute('ry', rx);
							rect.setAttribute('fill', ann.color ?? helixColor);
							rect.setAttribute('fill-opacity', String(ann.opacity ?? (parseFloat(cs?.getPropertyValue('--rv-helix-annot-opacity')) || 0.5)));
							rect.setAttribute('stroke', ann.color ?? helixColor);
							rect.setAttribute('stroke-opacity', '0.45');
							rect.setAttribute('stroke-width', String(ann.strokeWidth ?? 1.5));
							ins_hbox.appendChild(rect);
						});
						break;
					}
				}

				// Pair annotation / covariation / % canonical boxes
				for (const b of this._insetAnnotBoxes(allPairs, inPairs)) {
					const ic5 = inCoords[b.i], ic3 = inCoords[b.j];
					if (!ic5 || !ic3) continue;
					ins_abox.appendChild(this._mkPairAnnotRect(ic5.x, ic5.y, ic3.x, ic3.y,
						b.color, b.opacity ?? pAnnotOpa, b.strokeWidth ?? pAnnotSW, b.padding ?? pAnnotPad, baseR));
				}
				// Base letters / fill circles
				allPairs.forEach(ps => {
					[
						[col5x, ps.i],
						[col3x, ps.j]
					].forEach(([cx, ri]) => {
						const bd = this._rna.baseDisplay?.[ri];
						if (!bd || bd.skip) return;
						const el = this._mkBaseElement(cx, inCoords[ri].y, bd, baseR, bsW);
						if (el) ins_base.appendChild(el);
					});
				});

				// Bonds (topmost)
				allPairs.forEach(ps => {
					if (ps.i < 0 || ps.j < 0) return; // Bulged base, no bond
					const ry = inCoords[ps.i].y;
					const b5 = (sequence?.[ps.i] || '?').toUpperCase();
					const b3 = (sequence?.[ps.j] || '?').toUpperCase();
					const canonPct = this._rna.pairCanonPct?.[ps.i] ?? null;
					this._mkStockholmBond(col5x, ry, col3x, ry, b5, b3, baseR, dotR, canonPct)
						.forEach(el => ins_bp.appendChild(el));
				});

				panel.appendChild(svg);

				// Hover
				// Hover glow covers the paired bases only, not the bulged ones kept in the panel
				const stemPositions = allPairs.filter(p => !p.bulge).flatMap(p => [p.i, p.j]);
				panel.addEventListener('mouseenter', () => {
					const glowSize = parseFloat(cs.getPropertyValue('--rv-inset-hover-glow')) || 6;
					stemPositions.forEach(idx => {
						const grp = this._scene.querySelector(`g[data-idx="${idx}"]`);
						if (!grp) return;
						grp._pkOrig = {
							filter: grp.style.filter
						};
						grp.style.filter = `drop-shadow(0 0 ${glowSize * 0.5}px ${pkColor}) drop-shadow(0 0 ${glowSize}px ${pkColor})`;
					});
				});
				panel.addEventListener('mouseleave', () => {
					stemPositions.forEach(idx => {
						const grp = this._scene.querySelector(`g[data-idx="${idx}"]`);
						if (!grp?._pkOrig) return;
						grp.style.filter = grp._pkOrig.filter;
						delete grp._pkOrig;
					});
				});

				this._pkPanelsEl.appendChild(panel);
			});

			if (!this._keepInsets) this._pkPanelsEl.style.display = this._alnActive ? 'none' : 'flex';

			return stemGroups.length;
		}

		// Size the inset panels and spread them over columns when they don't fit the canvas height.
		// Runs once per render (after all panels were built), over two animation frames.
		_schedulePkPanelLayout() {
			requestAnimationFrame(() => {
				const container = this._pkPanelsEl;
				if (!container) return;
				const panels = Array.from(container.children);
				if (!panels.length) return;

				// Step 1: constrain each panel to 1/15th of canvas width via CSS variable
				const canvasW = this._canvas?.clientWidth || container.parentElement?.clientWidth || 0;
				const panelW = canvasW > 0 ? Math.round(canvasW / 15) : 120;
				this._root.style.setProperty('--rv-inset-max-width', panelW + 'px');

				// Step 2: multi-column layout (needs a fresh rAF so browser reflects new sizes)
				requestAnimationFrame(() => {
					if (!container.isConnected || panels.some(p => p.parentNode !== container)) return; // Re-rendered meanwhile
					// Measure from a clean state: an earlier _scaleOverlays() may have fixed the container's
					// height (flex items would shrink to fit) and scaled it (getBoundingClientRect is scaled).
					container.style.transform = '';
					container.style.width = '';
					container.style.height = '';
					for (const p of panels) {
						p.style.position = '';
						p.style.left = '';
						p.style.top = '';
					}
					const canvasH = this._canvas?.clientHeight || container.parentElement?.clientHeight || 600;
					const available = canvasH - 52 - 16 - 16;
					const gap = 8;
					const heights = panels.map(p => p.offsetHeight);
					const colW = Math.max(panelW, ...panels.map(p => p.offsetWidth));

					const cols = [
						[]
					];
					let colH = 0;
					for (let i = 0; i < panels.length; i++) {
						const next = colH + (cols[cols.length - 1].length > 0 ? gap : 0) + heights[i];
						if (next > available && cols[cols.length - 1].length > 0) {
							cols.push([]);
							colH = 0;
						}
						cols[cols.length - 1].push(i);
						colH += (cols[cols.length - 1].length > 1 ? gap : 0) + heights[i];
					}
					if (cols.length > 1) {
						cols.forEach((col, ci) => {
							let y = 0;
							col.forEach(i => {
								panels[i].style.position = 'absolute';
								panels[i].style.left = (ci * (colW + gap)) + 'px';
								panels[i].style.top = y + 'px';
								y += heights[i] + gap;
							});
						});
						container.style.width = (cols.length * (colW + gap) - gap) + 'px';
						container.style.height = Math.max(...cols.map(col =>
							col.reduce((s, i) => s + heights[i] + gap, 0) - gap
						)) + 'px';
					}
					// Scale the overlays only once the panels are placed
					this._scaleOverlays();
				});
			});
		}
		_renderSsConsAnnotations(gLines, gLabels, coords, n, features, pairs, pseudoPairs, cs) {
			const cx = coords.reduce((s, c) => s + c.x, 0) / n;
			const cy = coords.reduce((s, c) => s + c.y, 0) / n;

			// Compute signed area of backbone polygon to determine winding order.
			// Positive = counterclockwise (SVG y-down: clockwise visually), so the outside is to the left of the forward direction.
			// We use this to flip normals globally so they always point outside.
			let signedArea = 0;
			for (let i = 0; i < n; i++) {
				const j = (i + 1) % n;
				signedArea += coords[i].x * coords[j].y - coords[j].x * coords[i].y;
			}
			// outwardSign: +1 means left-perpendicular (-dy, dx) points outside, -1 means right does
			const outwardSign = signedArea >= 0 ? -1 : 1;
			const bbW = parseFloat(cs.getPropertyValue('--rv-backbone-width')) || 2;
			const baseR = parseFloat(cs.getPropertyValue('--rv-base-radius')) || 11;
			const idxOff = parseFloat(cs.getPropertyValue('--rv-base-index-offset')) || 26;
			const lineCol = cs.getPropertyValue('--rv-text').trim() || '#1f2328';
			const lblCol = cs.getPropertyValue('--rv-base-index-color').trim() || '#656d76';
			const bgCol = cs.getPropertyValue('--rv-bg').trim() || '#ffffff';
			// Auto-scale label font size so labels stay ~13px on screen regardless of structure size
			const _minX = Math.min(...coords.map(c => c.x)),
				_maxX = Math.max(...coords.map(c => c.x));
			const _minY = Math.min(...coords.map(c => c.y)),
				_maxY = Math.max(...coords.map(c => c.y));
			const _pw = this._canvas?.clientWidth || 800;
			const _ph = this._canvas?.clientHeight || 600;
			const _fitScale = Math.min((_pw - 100) / ((_maxX - _minX) || 1), (_ph - 100) / ((_maxY - _minY) || 1), 2);
			const _annotLblFSz = parseFloat(cs.getPropertyValue('--rv-annot-label-font-size')) || 12;
			const lSz = Math.min(baseR * 3, Math.max(baseR * 0.5, _annotLblFSz / _fitScale));
			const lFont = cs.getPropertyValue('--rv-base-index-font').trim() || 'monospace';
			// pad < baseR+idxOff so SS_cons lines sit inside the index label radius,
			// loop indices go inward so there is no conflict, helix indices are already outside
			const pad = baseR + lSz * 1.2;

			// Pseudoknot partner map
			const pkPartner = new Map();
			for (const p of pseudoPairs) {
				pkPartner.set(p.i, p.j);
				pkPartner.set(p.j, p.i);
			}

			// Helix position set for arc-vs-line decision
			const helixPos = new Set();
			for (let i = 0; i < n; i++) {
				if (pairs[i] >= 0) helixPos.add(i);
			}

			// Pre-pass: if any position in a feature's run touches a helix base,
			// mark all positions in that run as helix-like so overlapping features
			// (e.g. tr_6 and rm2_csra_motif.rev sharing the same bases) both use
			// straight lines rather than one curve and one straight line.
			// We must do this before rendering so all features see the same helixPos.
			for (const [, positions] of Object.entries(features)) {
				if (!positions.length) continue;
				// Use a simple gap split here (same threshold as toRuns)
				const runs2 = [];
				let r2 = [positions[0]];
				for (let k = 1; k < positions.length; k++) {
					if (positions[k] <= positions[k - 1] + 3) r2.push(positions[k]);
					else {
						runs2.push(r2);
						r2 = [positions[k]];
					}
				}
				runs2.push(r2);
				for (const run of runs2) {
					if (run.some(i => helixPos.has(i)))
						run.forEach(i => helixPos.add(i));
				}
			}

			// Canvas occupancy map
			const occupied = [];
			const addOccupied = (cx2, cy2, tw, th) =>
				occupied.push({
					x: cx2 - tw / 2,
					y: cy2 - th / 2,
					w: tw,
					h: th
				});
			// Pre-fill occupancy with index label boxes and base circle footprints
			for (let i = 0; i < n; i++) {
				// Base circle, prevents labels landing on the structure
				addOccupied(coords[i].x, coords[i].y, baseR * 2 + lSz * 0.8, baseR * 2 + lSz * 0.8);
				if (i === 0 || (i + 1) % 10 === 0 || i === n - 1) {
					const pi = Math.max(0, i - 1),
						ni2 = Math.min(n - 1, i + 1);
					const tx = coords[ni2].x - coords[pi].x,
						ty = coords[ni2].y - coords[pi].y;
					const tl = Math.hypot(tx, ty) || 1;
					let inx = -ty / tl,
						iny = tx / tl;
					if ((coords[i].x - cx) * inx + (coords[i].y - cy) * iny < 0) {
						inx = -inx;
						iny = -iny;
					}
					// Unpaired (loop) bases: index is placed inward, flip direction
					const inLoop = pairs[i] < 0 && !pkPartner.has(i);
					if (inLoop) {
						inx = -inx;
						iny = -iny;
					}
					const ix = coords[i].x + inx * (baseR + idxOff);
					const iy = coords[i].y + iny * (baseR + idxOff);
					addOccupied(ix, iy, lSz * 4.5, lSz * 2.2);
				}
			}

			// Register helix annotation boxes (rotated rects, use the axis-aligned bounding box)
			if (this._showPairAnnotations && !this._covCanonMode && this._rna?.helixAnnotations?.length) {
				const hPad = parseFloat(cs.getPropertyValue('--rv-helix-annot-padding')) || baseR * 1.7;
				for (const ann of this._rna.helixAnnotations) {
					const annPad = ann.padding ?? hPad;
					for (const sh of (ann.subHelices || [])) {
						const p5 = sh.pos5p.filter(ri => ri >= 0 && ri < n);
						const p3 = sh.pos3p.filter(ri => ri >= 0 && ri < n);
						if (!p5.length || !p3.length) continue;
						const xs = [...p5, ...p3].map(ri => coords[ri].x);
						const ys = [...p5, ...p3].map(ri => coords[ri].y);
						const bx = Math.min(...xs) - annPad,
							by = Math.min(...ys) - annPad;
						const bw = Math.max(...xs) - Math.min(...xs) + annPad * 2;
						const bh = Math.max(...ys) - Math.min(...ys) + annPad * 2;
						occupied.push({
							x: bx,
							y: by,
							w: bw,
							h: bh
						});
					}
				}
			}

			// Register pair annotation boxes
			if (this._showPairAnnotations && this._rna?.pairAnnotations?.length) {
				const defPad = parseFloat(cs.getPropertyValue('--rv-pair-annot-padding')) || 5;
				for (const ann of this._rna.pairAnnotations) {
					let i = ann.i,
						j = ann.j;
					if (i == null) {
						i = pairs[j];
					} else if (j == null) {
						j = pairs[i];
					}
					if (i == null || j == null || i < 0 || j < 0 || i >= n || j >= n) continue;
					const pad2 = ann.padding ?? defPad;
					const mx = (coords[i].x + coords[j].x) / 2;
					const my = (coords[i].y + coords[j].y) / 2;
					const hw = Math.hypot(coords[j].x - coords[i].x, coords[j].y - coords[i].y) / 2 + pad2;
					const hh = pad2;
					occupied.push({
						x: mx - hw,
						y: my - hh,
						w: hw * 2,
						h: hh * 2
					});
				}
			}

			// Arc-length helpers
			const arcLen = (pts) => {
				const L = [0];
				for (let k = 1; k < pts.length; k++)
					L.push(L[k - 1] + Math.hypot(pts[k].x - pts[k - 1].x, pts[k].y - pts[k - 1].y));
				return L;
			};
			const ptAtT = (pts, L, t) => {
				const tot = L[L.length - 1];
				if (tot === 0) return pts[0];
				const tgt = Math.max(0, Math.min(tot, t * tot));
				for (let k = 1; k < L.length; k++) {
					if (L[k] >= tgt || k === L.length - 1) {
						const frac = L[k] === L[k - 1] ? 0 : (tgt - L[k - 1]) / (L[k] - L[k - 1]);
						// Interpolate nx,ny so the label direction reflects the actual
						// midpoint normal rather than always using the first segment endpoint.
						const nxi = pts[k - 1].nx + frac * (pts[k].nx - pts[k - 1].nx);
						const nyi = pts[k - 1].ny + frac * (pts[k].ny - pts[k - 1].ny);
						const nl = Math.hypot(nxi, nyi) || 1;
						return {
							x: pts[k - 1].x + frac * (pts[k].x - pts[k - 1].x),
							y: pts[k - 1].y + frac * (pts[k].y - pts[k - 1].y),
							nx: nxi / nl,
							ny: nyi / nl
						};
					}
				}
				return pts[pts.length - 1];
			};

			// Merge labels that share a start position
			const edgeGap = lSz * 3.5;
			// posDirection maps ri to 'open' (5' arm) or 'close' (3' arm)
			// Built from ssConsPkPairs so arm boundaries are known exactly.
			const posDirection = new Map();
			if (this._rna.ssConsPkPairs)
				for (const fps of Object.values(this._rna.ssConsPkPairs))
					for (const ps of fps) {
						posDirection.set(ps.i, 'open');
						posDirection.set(ps.j, 'close');
					}
			// Also from pseudoPairs
			for (const ps of pseudoPairs) {
				posDirection.set(ps.i, 'open');
				posDirection.set(ps.j, 'close');
			}
			const toRuns = (positions) => {
				// Split on direction change (boundary between the 5' and 3' arms) or gap > 3 within same arm
				const runs = [];
				let run = [positions[0]];
				for (let k = 1; k < positions.length; k++) {
					const gap = positions[k] - positions[k - 1];
					const d0 = posDirection.get(positions[k - 1]);
					const d1 = posDirection.get(positions[k]);
					const dirChange = d0 && d1 && d0 !== d1;
					if (!dirChange && gap <= 3) run.push(positions[k]);
					else {
						runs.push(run);
						run = [positions[k]];
					}
				}
				runs.push(run);
				return runs;
			};
			// Per-position labels: every annotated position (non-'.' non-':') gets a label.
			// Features sharing a position get one merged label (alphabetically sorted).
			const posToNames = new Map(); // pos to [featureName, ...]
			for (const [name, positions] of Object.entries(features)) {
				for (const pos of positions) {
					if (!posToNames.has(pos)) posToNames.set(pos, []);
					posToNames.get(pos).push(name);
				}
			}
			const posLabel = new Map(); // pos to merged label string
			const posOwner = new Map(); // pos to the featureName that renders the label
			for (const [pos, names] of posToNames) {
				const sorted = [...new Set(names)].sort();
				posLabel.set(pos, sorted.join(', '));
				posOwner.set(pos, sorted[0]);
			}

			// Render each feature
			// Collect placements: render all bg rects first, then all texts on top
			const labelPlacements = [];
			// Collect all label tasks first so we can sort by base index before placing
			const pendingLabels = [];
			for (const [name, positions] of Object.entries(features)) {
				if (!positions.length) continue;
				const groups = toRuns(positions);
				for (const group of groups) {
					const isNaview = this._rna?._algo === 'naview';
					// For helix-arm groups, expand to include all positions between
					// first and last so the line passes through every base in the arm.
					// Skip in naview, helix arms aren't linear there.
					const expandedGroup = (!isNaview && group.some(i => helixPos.has(i))) ?
						Array.from({
							length: group[group.length - 1] - group[0] + 1
						}, (_, k) => group[0] + k) :
						group;
					const activeGroup = expandedGroup;
					// Per-position offset points, always outside via outwardSign
					const allLoop = !isNaview && activeGroup.every(i => !helixPos.has(i));

					const pts = activeGroup.map(i => {
						const pi = Math.max(0, i - 1),
							ni2 = Math.min(n - 1, i + 1);
						const tx = coords[ni2].x - coords[pi].x;
						const ty = coords[ni2].y - coords[pi].y;
						const tl = Math.hypot(tx, ty) || 1;
						// Left-perpendicular of forward direction, scaled by outwardSign
						const nx = -ty / tl * outwardSign;
						const ny = tx / tl * outwardSign;
						return {
							x: coords[i].x + nx * pad,
							y: coords[i].y + ny * pad,
							nx,
							ny
						};
					});

					// Use curve for pure-loop groups, straight lines for helix-arm groups
					let d;
					const bezSegs = []; // { p0,c1,c2,p1 } per segment
					if (pts.length < 2) {
						// Single-point annotation, no line to draw
					} else if (pts.length < 3 || !allLoop) {
						d = `M ${pts[0].x} ${pts[0].y}`;
						for (let k = 1; k < pts.length; k++) {
							d += ` L ${pts[k].x} ${pts[k].y}`;
							bezSegs.push({
								p0: pts[k - 1],
								c1: pts[k - 1],
								c2: pts[k],
								p1: pts[k]
							});
						}
					} else {
						// Tangent at each point = 90 degree rotation of outward normal,
						// chosen to face the direction of travel along the arc.
						const tangs = pts.map((p, k) => {
							const t1x = p.ny,
								t1y = -p.nx;
							const ref = k < pts.length - 1 ? {
								x: pts[k + 1].x - p.x,
								y: pts[k + 1].y - p.y
							} : {
								x: p.x - pts[k - 1].x,
								y: p.y - pts[k - 1].y
							};
							const fwd = ref.x * t1x + ref.y * t1y >= 0;
							return fwd ? {
								x: t1x,
								y: t1y
							} : {
								x: -t1x,
								y: -t1y
							};
						});
						d = `M ${pts[0].x} ${pts[0].y}`;
						for (let k = 0; k < pts.length - 1; k++) {
							const seg = Math.hypot(pts[k + 1].x - pts[k].x, pts[k + 1].y - pts[k].y);
							const scale = seg / 3;
							const c1x = pts[k].x + tangs[k].x * scale;
							const c1y = pts[k].y + tangs[k].y * scale;
							const c2x = pts[k + 1].x - tangs[k + 1].x * scale;
							const c2y = pts[k + 1].y - tangs[k + 1].y * scale;
							d += ` C ${c1x} ${c1y} ${c2x} ${c2y} ${pts[k+1].x} ${pts[k+1].y}`;
							bezSegs.push({
								p0: pts[k],
								c1: {
									x: c1x,
									y: c1y
								},
								c2: {
									x: c2x,
									y: c2y
								},
								p1: pts[k + 1]
							});
						}
					}
					// Evaluate a cubic bezier at parameter u in [0,1]
					const cubicPt = (s, u) => {
						const v = 1 - u;
						return {
							x: v * v * v * s.p0.x + 3 * v * v * u * s.c1.x + 3 * v * u * u * s.c2.x + u * u * u * s.p1.x,
							y: v * v * v * s.p0.y + 3 * v * v * u * s.c1.y + 3 * v * u * u * s.c2.y + u * u * u * s.p1.y,
						};
					};
					// Sample the actual drawn curve at a normalised arc-fraction t in [0,1].
					// Uses the bezSegs array, falls back to pts[0] for single-point paths.
					const curvePtAtT = (t) => {
						if (bezSegs.length === 0) return {
							x: pts[0].x,
							y: pts[0].y
						};
						if (bezSegs.length === 1) return cubicPt(bezSegs[0], t);
						// Distribute t uniformly across segments by count
						const raw = t * bezSegs.length;
						const si = Math.min(Math.floor(raw), bezSegs.length - 1);
						const u = raw - si;
						return cubicPt(bezSegs[si], u);
					};
					const path = document.createElementNS(NS, 'path');
					if (!d) {
						// pts.length < 2 means no path to draw, skip
					} else {
						path.setAttribute('d', d);
						path.setAttribute('class', 'rv-ss-cons-line');
						path.setAttribute('data-feat', name);
						path.style.cssText = `stroke:${lineCol};stroke-width:${bbW};fill:none;stroke-linecap:round;stroke-linejoin:round`;
						gLines.appendChild(path);
					}

					// Pre-compute segment bounding boxes, added after label placement
					const segM = bbW / 2 + lSz * 0.5;
					const segBoxes = [];
					for (let k = 0; k < pts.length - 1; k++) {
						segBoxes.push({
							x: Math.min(pts[k].x, pts[k + 1].x) - segM,
							y: Math.min(pts[k].y, pts[k + 1].y) - segM,
							w: Math.abs(pts[k + 1].x - pts[k].x) + 2 * segM,
							h: Math.abs(pts[k + 1].y - pts[k].y) + 2 * segM,
						});
					}

					// Collect label runs for this group
					const L = arcLen(pts);

					// Collapse consecutive positions with the same label into one label run
					const labelRuns = [];
					for (let k = 0; k < group.length; k++) {
						const pos = group[k];
						if (posOwner.get(pos) !== name) continue;
						const labelText = posLabel.get(pos) ?? name;
						const last = labelRuns[labelRuns.length - 1];
						if (last && last.labelText === labelText) last.endK = k;
						else labelRuns.push({
							labelText,
							startK: k,
							endK: k
						});
					}
					for (const {
							labelText,
							startK,
							endK
						}
						of labelRuns) {
						const tw = labelText.length * lSz * 0.62 + lSz * 0.5;
						const akStart = activeGroup.indexOf(group[startK]);
						const akEnd = activeGroup.indexOf(group[endK]);
						const midK = (akStart + akEnd) / 2;
						const tBase = activeGroup.length > 1 ? midK / (activeGroup.length - 1) : 0.5;
						// Capture all context needed for placement
						pendingLabels.push({
							baseIdx: group[startK],
							labelText,
							tw,
							tBase,
							name,
							pts: pts.slice(),
							L: arcLen(pts),
							curvePtAtT,
						});
					}

					// Add segments to occupancy now (they block future labels in the same pass)
					for (const sb of segBoxes) occupied.push(sb);
				}
			}

			// Place labels in base-index order (lower index first)
			pendingLabels.sort((a, b) => a.baseIdx - b.baseIdx);
			for (const {
					labelText,
					tw,
					tBase,
					name,
					pts,
					L,
					curvePtAtT,
					baseIdx
				}
				of pendingLabels) {
				const th = lSz * 1.3;
				const occMargin = th * 0.5;
				const placeLabel = (layout, t) => {
					const arcMid = curvePtAtT(t);
					labelPlacements.push({
						layout,
						labelText,
						arcMid,
						name
					});
					const bgP = lSz * 0.35;
					occupied.push({
						x: layout.bx - bgP,
						y: layout.by - bgP,
						w: layout.bw + bgP * 2,
						h: layout.bh + bgP * 2
					});
					// Register leader line as an axis-aligned bounding box
					const lx1 = Math.min(arcMid.x, layout.lx),
						lx2 = Math.max(arcMid.x, layout.lx);
					const ly1 = Math.min(arcMid.y, layout.ly),
						ly2 = Math.max(arcMid.y, layout.ly);
					const lm = bbW;
					occupied.push({
						x: lx1 - lm,
						y: ly1 - lm,
						w: lx2 - lx1 + lm * 2,
						h: ly2 - ly1 + lm * 2
					});
				};
				const countOverlaps = (b, arcMid) => {
					let n = 0;
					for (const o of occupied) {
						// Label box overlap
						if (b.bx < o.x + o.w + occMargin && b.bx + b.bw > o.x - occMargin &&
							b.by < o.y + o.h + occMargin && b.by + b.bh > o.y - occMargin) {
							n++;
							continue;
						}
						// Leader line crosses this occupied box (only check if arcMid provided)
						if (arcMid && lineIntersectsBox(arcMid.x, arcMid.y, b.lx, b.ly, o.x, o.y, o.x + o.w, o.y + o.h)) n++;
					}
					return n;
				};
				// Check if segment (x1,y1)-(x2,y2) intersects axis-aligned box (bx0,by0)-(bx1,by1)
				const lineIntersectsBox = (x1, y1, x2, y2, bx0, by0, bx1, by1) => {
					// Cohen-Sutherland quick reject
					if (Math.min(x1, x2) > bx1 || Math.max(x1, x2) < bx0) return false;
					if (Math.min(y1, y2) > by1 || Math.max(y1, y2) < by0) return false;
					// Parametric clip
					const dx = x2 - x1,
						dy = y2 - y1;
					let tmin = 0,
						tmax = 1;
					for (const [p, q] of [
							[-dx, x1 - bx0],
							[dx, bx1 - x1],
							[-dy, y1 - by0],
							[dy, by1 - y1]
						]) {
						if (p === 0) {
							if (q < 0) return false;
							continue;
						}
						const t = q / p;
						if (p < 0) {
							if (t < tmin) return false;
							tmax = Math.min(tmax, t);
						} else {
							if (t > tmax) return false;
							tmin = Math.max(tmin, t);
						}
					}
					return tmin <= tmax;
				};
				const labelLayoutDir = (pt, dx, dy, dist) => {
					const ax = pt.x + dx * dist,
						ay = pt.y + dy * dist;
					const isLR = Math.abs(dx) >= Math.abs(dy);
					if (isLR) {
						if (dx < 0) return {
							lx: ax,
							ly: ay,
							anchor: 'end',
							bx: ax - tw,
							by: ay - th / 2,
							bw: tw,
							bh: th
						};
						else return {
							lx: ax,
							ly: ay,
							anchor: 'start',
							bx: ax,
							by: ay - th / 2,
							bw: tw,
							bh: th
						};
					} else {
						return {
							lx: ax,
							ly: ay,
							anchor: 'middle',
							bx: ax - tw / 2,
							by: ay - th / 2,
							bw: tw,
							bh: th
						};
					}
				};
				const pt0 = ptAtT(pts, L, tBase);
				const onx = pt0.nx,
					ony = pt0.ny;
				const angles = Array.from({
					length: 58
				}, (_, i) => -70 + i * 2.5).map(a => a * Math.PI / 180);
				const dirs = angles.map(a => {
					const cos = Math.cos(a),
						sin = Math.sin(a);
					return {
						dx: onx * cos - ony * sin,
						dy: onx * sin + ony * cos
					};
				});
				const dists = Array.from({
					length: 30
				}, (_, i) => edgeGap * (0.5 + i * 0.1));
				let bestLayout = null,
					bestT = tBase,
					bestOv = Infinity,
					bestDist2 = -1;
				let placed = false;
				const arcMid0 = curvePtAtT(tBase);
				outer: for (const dist of dists) {
					for (const {
							dx,
							dy
						}
						of dirs) {
						const layout = labelLayoutDir(pt0, dx, dy, dist);
						const nov = countOverlaps(layout, arcMid0);
						const bcx = layout.bx + layout.bw / 2,
							bcy = layout.by + layout.bh / 2;
						const minD = occupied.length ?
							Math.min(...occupied.map(o => Math.hypot(bcx - (o.x + o.w / 2), bcy - (o.y + o.h / 2)))) :
							Infinity;
						if (nov < bestOv || (nov === bestOv && minD > bestDist2)) {
							bestOv = nov;
							bestLayout = layout;
							bestT = tBase;
							bestDist2 = minD;
						}
						if (nov === 0) {
							placeLabel(layout, tBase);
							placed = true;
							break outer;
						}
					}
				}
				if (!placed) placeLabel(bestLayout ?? labelLayoutDir(pt0, onx, ony, dists[0]), bestT);
			}
			// Helper: find the point on the label bg-box edge that lies on the
			// line from arcMid toward the box centre. This gives a clean edge-exit
			// point for the leader line so it never overlaps the text.

			// Three-pass DOM rendering: leader lines, then bg+text groups (so text is on top of leader)
			const bgPad = lSz * 0.35;

			// Pass 1: leader lines, stored by index so drag can update x1/y1
			const leaderEls = [];
			for (const {
					layout,
					arcMid
				}
				of labelPlacements) {
				const dist = Math.hypot(layout.lx - arcMid.x, layout.ly - arcMid.y);
				if (dist > bbW) {
					const leader = document.createElementNS(NS, 'line');
					leader.setAttribute('x1', layout.lx);
					leader.setAttribute('y1', layout.ly);
					leader.setAttribute('x2', arcMid.x);
					leader.setAttribute('y2', arcMid.y);
					leader.setAttribute('class', 'rv-ss-cons-leader');
					leader.style.cssText = `stroke:${lineCol};stroke-width:${bbW};fill:none;stroke-linecap:round`;
					gLabels.appendChild(leader);
					leaderEls.push(leader);
				} else {
					leaderEls.push(null);
				}
			}

			// Pass 2: bg rect + text grouped together, draggable
			labelPlacements.forEach(({
				layout,
				labelText,
				name: featName
			}, idx) => {
				const g = document.createElementNS(NS, 'g');
				g.style.cursor = 'grab';

				const bg = document.createElementNS(NS, 'rect');
				bg.setAttribute('x', layout.bx - bgPad);
				bg.setAttribute('y', layout.by - bgPad);
				bg.setAttribute('width', layout.bw + bgPad * 2);
				bg.setAttribute('height', layout.bh + bgPad * 2);
				bg.setAttribute('fill', bgCol);
				bg.setAttribute('stroke', 'none');
				bg.setAttribute('class', 'rv-ss-cons-bg');
				bg.setAttribute('data-feat', featName);
				g.appendChild(bg);

				const txt = document.createElementNS(NS, 'text');
				txt.setAttribute('x', layout.lx);
				txt.setAttribute('y', layout.ly);
				txt.setAttribute('text-anchor', layout.anchor);
				txt.setAttribute('dominant-baseline', 'middle');
				txt.setAttribute('class', 'rv-ss-cons-label');
				txt.setAttribute('data-feat', featName);
				txt.style.cssText = `font-size:${lSz}px;font-weight:bold;fill:${lblCol};font-family:${lFont}`;
				txt.textContent = labelText;
				g.appendChild(txt);
				gLabels.appendChild(g);

				// Drag handling, SVG coordinate space
				const leader = leaderEls[idx];
				let dragging = false,
					startMx = 0,
					startMy = 0,
					startGx = 0,
					startGy = 0;
				const svgEl = gLabels.ownerSVGElement ?? gLabels.closest('svg');
				const toSVG = (clientX, clientY) => {
					if (!svgEl) return {
						x: clientX,
						y: clientY
					};
					const pt = svgEl.createSVGPoint();
					pt.x = clientX;
					pt.y = clientY;
					return pt.matrixTransform(svgEl.getScreenCTM().inverse());
				};
				g.addEventListener('mousedown', e => {
					if (e.button !== 0) return;
					e.preventDefault();
					e.stopPropagation();
					dragging = true;
					g.style.cursor = 'grabbing';
					const p = toSVG(e.clientX, e.clientY);
					startMx = p.x;
					startMy = p.y;
					// Current translation from transform
					const t = g.transform?.baseVal?.[0];
					startGx = t ? t.matrix.e : 0;
					startGy = t ? t.matrix.f : 0;
					const onMove = ev => {
						if (!dragging) return;
						const p2 = toSVG(ev.clientX, ev.clientY);
						const dx = p2.x - startMx,
							dy = p2.y - startMy;
						const nx = startGx + dx,
							ny = startGy + dy;
						g.setAttribute('transform', `translate(${nx},${ny})`);
						// Update leader x1/y1 to follow the label anchor
						if (leader) {
							leader.setAttribute('x1', layout.lx + nx);
							leader.setAttribute('y1', layout.ly + ny);
						}
					};
					const onUp = () => {
						dragging = false;
						g.style.cursor = 'grab';
						window.removeEventListener('mousemove', onMove);
						window.removeEventListener('mouseup', onUp);
					};
					window.addEventListener('mousemove', onMove);
					window.addEventListener('mouseup', onUp);
				});
			});
		}
		_openAbout() {
			this._settingsPanel?.classList.remove('rv-visible');
			this._aboutPanel?.classList.toggle('rv-visible');
			if (this._aboutPanel?.classList.contains('rv-visible')) {
				const rgba = getComputedStyle(this._aboutPanel).backgroundColor;
				const m = rgba.match(/[\d.]+/g);
				if (m && m.length >= 3) {
					const lum = (0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2]) / 255;
					this._root.style.setProperty('--rv-logo-filter', lum < 0.4 ? 'invert(1)' : 'none');
				}
			}
		}
		_openRfam() {
			this._settingsPanel?.classList.remove('rv-visible');
			this._aboutPanel?.classList.remove('rv-visible');
			this._rfamPanel?.classList.toggle('rv-visible');
		}
		async fetchRfam(rfamId) {
			if (!/^RF\d+$/i.test(rfamId)) throw new Error(`Invalid Rfam ID "${rfamId}": must be RF followed by digits`);
			let text;
			if (window.electronAPI?.fetchRfam) {
				text = await window.electronAPI.fetchRfam(rfamId.toUpperCase());
			} else {
				const url = `https://rfview.incarnatolab.com/rfam-proxy.php?id=${rfamId.toUpperCase()}`;
				const resp = await fetch(url);
				if (!resp.ok) throw new Error(`HTTP ${resp.status} - could not retrieve ${rfamId}`);
				text = await resp.text();
			}
			const incoming = RFviewJS.parseStockholmFile(text, rfamId.toUpperCase());
			if (this._structLayouts?.length) {
				const existing = this._snapshotStructures();
				// Show the last added structure right away (no extra switch / animation)
				this.load({
					structures: [...existing, ...incoming],
					showColors: this._showColors,
					_startIdx: existing.length + incoming.length - 1,
				});
			} else {
				this.load({
					structures: incoming,
					showColors: this._showColors
				});
			}
		}
		// Settings row: text label + colour input, onInput(value) runs on every change
		_makeColorRow(label, value, onInput) {
			const row = document.createElement('div');
			row.className = 'rv-setting-row';
			row.innerHTML = `<span class="rv-setting-label">${escHtml(label)}</span>` +
				`<input type="color" value="${escHtml(value)}" style="width:44px;height:24px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;cursor:pointer;padding:1px 2px">`;
			row.querySelector('input[type=color]').addEventListener('input', e => onInput(e.target.value));
			return row;
		}
		_openSettings() {
			this._aboutPanel?.classList.remove('rv-visible');
			if (!this._settingsPanel) return;
			const _gv = v => getComputedStyle(this._root).getPropertyValue(v).trim();
			const q = s => this._settingsPanel.querySelector(s);
			const toHex = color => {
				const m = color.match(/\d+/g);
				if (!m || color.startsWith('#')) return color;
				return '#' + m.slice(0, 3).map(n => parseInt(n).toString(16).padStart(2, '0')).join('');
			};
			// Read color values: prefer declared CSS custom property, fall back to computed stroke/fill
			const readColor = (cssVar, elSel, cssProp) => {
				const v = _gv(cssVar);
				if (v) return toHex(v);
				const el = this._svgEl?.querySelector(elSel);
				if (el) return toHex(getComputedStyle(el)[cssProp] || '') || null;
				return null;
			};
			q('.rv-set-backbone').value = readColor('--rv-backbone', '.rv-backbone', 'stroke') || '#111111';
			q('.rv-set-basepair').value = readColor('--rv-basepair', '.rv-basepair', 'stroke') || '#111111';
			// Read numeric values from CSS var or from actual rendered element attributes
			const readNum = (cssVar, elSel, attr) => {
				const v = parseFloat(_gv(cssVar));
				if (v) return v;
				const el = this._svgEl?.querySelector(elSel);
				return el ? parseFloat(el.getAttribute(attr)) || 0 : 0;
			};
			const r = readNum('--rv-base-radius', '.rv-base-circle', 'r') || 11;
			const lf = readNum('--rv-base-label-font-size', '.rv-base-label', 'font-size') || parseFloat(getComputedStyle(this._svgEl?.querySelector('.rv-base-label') || document.body).fontSize) || 13;
			const xf = readNum('--rv-base-index-font-size', '.rv-base-index', 'font-size') || parseFloat(getComputedStyle(this._svgEl?.querySelector('.rv-base-index') || document.body).fontSize) || 12;
			q('.rv-set-radius').value = r;
			q('.rv-val-radius').textContent = r;
			q('.rv-set-lbl-font').value = lf;
			q('.rv-val-lbl-font').textContent = lf;
			q('.rv-set-idx-font').value = xf;
			q('.rv-val-idx-font').textContent = xf;
			// Stockholm structures: circle size controls everything, base font slider is meaningless
			const isStockholm = !!this._rna?.baseDisplay;
			const radiusRow = q('.rv-row-radius');
			const lblFontRow = q('.rv-row-lbl-font');
			if (radiusRow) {
				const lbl = radiusRow.querySelector('.rv-setting-label');
				if (lbl) lbl.firstChild.textContent = isStockholm ? 'Base size  ' : 'Circle size  ';
			}
			if (lblFontRow) lblFontRow.style.display = isStockholm ? 'none' : '';
			// Color Map tab, visible only when current structure has reactivity
			const hasReact = !!this._rna?.values;
			const cmTab = q('.rv-settings-tab[data-tab="colormap"]');
			const cmPane = q('.rv-settings-pane[data-pane="colormap"]');
			if (cmTab) cmTab.style.display = hasReact ? '' : 'none';
			if (cmPane) cmPane.style.display = hasReact ? '' : 'none';
			// If colormap tab was active but structure has no reactivity, fall back to appearance
			if (!hasReact && cmTab?.classList.contains('rv--active')) {
				q('.rv-settings-tab[data-tab="appearance"]')?.click();
			}
			// Sync the colour scales from the current structure only
			this._setCmState('react', this._rna?.colorMap?.stops ? this._rna.colorMap : this._getDefaultShapeColorMap());
			// Probability tab, visible only when the current structure has pairing probabilities
			const probRec = this._probRec();
			const ppTab = q('.rv-tab-pairprob');
			if (ppTab) ppTab.style.display = probRec ? '' : 'none';
			if (!probRec && ppTab?.classList.contains('rv--active')) q('.rv-settings-tab[data-tab="appearance"]')?.click();
			this._setCmState('prob', probRec?.pairProbColorMap || this._getDefaultProbColorMap());
			this._settingsPanel.classList.add('rv-visible');
			// Outline tab (outline mode only)
			const ow = parseFloat(_gv('--rv-outline-width')) || 25;
			q('.rv-set-outline-w').value = ow;
			q('.rv-val-outline-w').textContent = ow;
			this._syncOutlineTab();
			// Pair annotation section
			const paTab = this._settingsPanel.querySelector('.rv-tab-pannot');
			const paPane = this._settingsPanel.querySelector('.rv-settings-pane[data-pane="pannot"]');
			const pAnnots = this._rna?.pairAnnotations;
			const hasAnnots = !!pAnnots?.length;
			if (paTab) paTab.style.display = hasAnnots ? '' : 'none';
			// If annotations tab was active but annotations are now gone, fall back to appearance
			if (!hasAnnots && paTab?.classList.contains('rv--active')) {
				this._settingsPanel.querySelectorAll('.rv-settings-tab,.rv-settings-pane').forEach(el => el.classList.remove('rv--active'));
				this._settingsPanel.querySelector('.rv-settings-tab[data-tab="appearance"]')?.classList.add('rv--active');
				this._settingsPanel.querySelector('.rv-settings-pane[data-pane="appearance"]')?.classList.add('rv--active');
			}
			if (hasAnnots && paPane) {
				// Sync slider values from current CSS variables
				const gvNum = (cssVar, def) => parseFloat(_gv(cssVar)) || def;
				const setSlider = (sel, valSel, v) => {
					const el = q(sel);
					if (!el) return;
					el.value = v;
					const lbl = q(valSel);
					if (lbl) lbl.textContent = v;
				};
				setSlider('.rv-set-pa-opac', '.rv-val-pa-opac', gvNum('--rv-pair-annot-opacity', 0.5));
				setSlider('.rv-set-pa-stroke', '.rv-val-pa-stroke', gvNum('--rv-pair-annot-stroke-width', 1.5));
				setSlider('.rv-set-pa-pad', '.rv-val-pa-pad', gvNum('--rv-pair-annot-padding', 16));
				setSlider('.rv-set-ha-opac', '.rv-val-ha-opac', gvNum('--rv-helix-annot-opacity', 0.5));
				setSlider('.rv-set-ha-pad', '.rv-val-ha-pad', gvNum('--rv-helix-annot-padding', 25));
				// Show helix settings section only when helixAnnotations are loaded
				const haSection = this._settingsPanel.querySelector('.rv-ha-settings');
				if (haSection) haSection.style.display = this._rna?.helixAnnotations?.length ? 'block' : 'none';
				const haColorPicker = this._settingsPanel.querySelector('.rv-set-ha-color');
				if (haColorPicker) {
					const cur = getComputedStyle(this._root).getPropertyValue('--rv-helix-annot-color').trim() || '#aff0a8';
					const hexMatch = cur.match(/#[0-9a-f]{6}/i);
					haColorPicker.value = hexMatch ? hexMatch[0] : '#064e3b';
					haColorPicker.oninput = () => { // Property: the panel is reopened many times
						this._root.style.setProperty('--rv-helix-annot-color', haColorPicker.value);
						this._renderSoon();
					};
				}
				// Build category color pickers
				const paColorDiv = this._settingsPanel.querySelector('.rv-pa-colors');
				if (paColorDiv) {
					paColorDiv.innerHTML = '';
					// Canonical pairs gradient pickers
					if (this._covCanonMode) {
						const gradStops = [{
								key: 'Low (0%)',
								prop: '_covCanonLow',
								def: '#d73027'
							},
							{
								key: 'Mid (50%)',
								prop: '_covCanonMid',
								def: '#fee090'
							},
							{
								key: 'High (100%)',
								prop: '_covCanonHigh',
								def: '#1a9850'
							},
						];
						gradStops.forEach(({
							key,
							prop,
							def
						}) => {
							paColorDiv.appendChild(this._makeColorRow(key, this[prop] || def, v => {
								this[prop] = v;
								this._applyCovCanonColoring();
								this._buildPairAnnotLegend(null, true);
							}));
						});
					} else {
						const cm = this._rna.pairAnnotColorMap;
						if (cm?.length) {
							cm.forEach(({
								key,
								color
							}) => {
								paColorDiv.appendChild(this._makeColorRow(key || ANNOT_MISSING_KEY, color, newColor => {
									// Update all annotation objects with this key on current + layout
									const updateAnns = anns => {
										if (anns)
											for (const a of anns)
												if (a.key === key) a.color = newColor;
									};
									updateAnns(this._rna?.pairAnnotations);
									updateAnns(this._structLayouts?.[this._currentStructIdx]?.pairAnnotations);
									// Update colorMap entries
									const updateCM = cm2 => {
										if (cm2) {
											const e = cm2.find(x => x.key === key);
											if (e) e.color = newColor;
										}
									};
									updateCM(this._rna?.pairAnnotColorMap);
									updateCM(this._structLayouts?.[this._currentStructIdx]?.pairAnnotColorMap);
									this._buildPairAnnotLegend(this._rna.pairAnnotColorMap, this._rna?.isCovAnnot);
									this._renderSoon();
								}));
							});
						} else {
							// No color map (single color), so show one picker using first annotation's color
							const defaultColor = pAnnots[0]?.color || ANNOT_DEFAULT_COLOR;
							paColorDiv.appendChild(this._makeColorRow('Annotation color', defaultColor, c => {
								const updateAnns = anns => {
									if (anns)
										for (const a of anns) a.color = c;
								};
								updateAnns(this._rna?.pairAnnotations);
								updateAnns(this._structLayouts?.[this._currentStructIdx]?.pairAnnotations);
								this._renderSoon();
							}));
						}
					} // End else (non-canon mode)
				}
			}
			// Sync General tab checkbox
			const relaxedChk = q('.rv-set-relaxed-seq');
			if (relaxedChk) relaxedChk.checked = this._relaxedSequence;
		}
		_bindSettingsEvents() {
			const p = this._settingsPanel;
			const q = s => p.querySelector(s);
			// Tab switching
			p.querySelectorAll('.rv-settings-tab').forEach(tab => {
				tab.addEventListener('click', () => {
					p.querySelectorAll('.rv-settings-tab').forEach(t => t.classList.remove('rv--active'));
					p.querySelectorAll('.rv-settings-pane').forEach(t => t.classList.remove('rv--active'));
					tab.classList.add('rv--active');
					p.querySelector(`.rv-settings-pane[data-pane="${tab.dataset.tab}"]`)?.classList.add('rv--active');
				});
			});
			// Debounced re-render for geometry changes
			let _rt;
			const rerender = () => {
				clearTimeout(_rt);
				_rt = setTimeout(() => this._render(), 60);
			};
			// Color pickers, instant CSS update
			q('.rv-set-backbone').addEventListener('input', e => {
				this._root.style.setProperty('--rv-backbone', e.target.value);
			});
			q('.rv-set-basepair').addEventListener('input', e => {
				this._root.style.setProperty('--rv-basepair', e.target.value);
			});
			// Range sliders
			const bindRange = (sel, cssVar, valSel, unit = '', needRender = false) => {
				const inp = q(sel),
					lbl = q(valSel);
				inp.addEventListener('input', () => {
					lbl.textContent = inp.value;
					this._root.style.setProperty(cssVar, inp.value + unit);
					if (needRender) rerender();
				});
			};
			bindRange('.rv-set-radius', '--rv-base-radius', '.rv-val-radius', '', true);
			bindRange('.rv-set-lbl-font', '--rv-base-label-font-size', '.rv-val-lbl-font', 'px', false);
			bindRange('.rv-set-idx-font', '--rv-base-index-font-size', '.rv-val-idx-font', 'px', false);
			bindRange('.rv-set-pa-opac', '--rv-pair-annot-opacity', '.rv-val-pa-opac', '', true);
			bindRange('.rv-set-pa-stroke', '--rv-pair-annot-stroke-width', '.rv-val-pa-stroke', '', true);
			bindRange('.rv-set-pa-pad', '--rv-pair-annot-padding', '.rv-val-pa-pad', '', true);
			bindRange('.rv-set-ha-opac', '--rv-helix-annot-opacity', '.rv-val-ha-opac', '', true);
			bindRange('.rv-set-ha-pad', '--rv-helix-annot-padding', '.rv-val-ha-pad', '', true);
			// Colour by nucleotide
			const nucChk = q('.rv-set-nuc-on');
			if (nucChk) {
				nucChk.checked = this._nucColorOn;
				nucChk.addEventListener('change', () => { this._nucColorOn = nucChk.checked; this._render(); });
			}
			p.querySelectorAll('.rv-set-nuc').forEach(inp => {
				inp.value = this._nucColors[inp.dataset.nuc];
				inp.addEventListener('input', () => {
					this._nucColors[inp.dataset.nuc] = inp.value;
					if (this._nucColorOn) rerender();
				});
			});
			bindRange('.rv-set-outline-w', '--rv-outline-width', '.rv-val-outline-w', '', true);
			q('.rv-outline-add').addEventListener('click', () => this.addOutlineDomain());


			// General tab: relaxed sequence checkbox
			const relaxedChk = q('.rv-set-relaxed-seq');
			if (relaxedChk) {
				relaxedChk.checked = this._relaxedSequence;
				relaxedChk.addEventListener('change', () => {
					this._relaxedSequence = relaxedChk.checked;
				});
			}
			// General tab: helix mirroring in Extended Radiate (redraws a structure shown with it)
			const mirrorChk = q('.rv-set-ext-mirror');
			if (mirrorChk) {
				mirrorChk.checked = this._extMirror;
				mirrorChk.addEventListener('change', () => {
					this._extMirror = mirrorChk.checked;
					if (this._rna?._algo === 'extradiate' && !this._alnActive) {
						this._cancelAnimation(true);
						const saved = this._layoutAlgo;
						this._layoutAlgo = 'extradiate';
						const rna = this._relayoutStructure(this._currentStructIdx);
						this._layoutAlgo = saved;
						if (rna) this._rna = rna;
						this._refreshView();
					}
				});
			}
			// General tab: disable helix mirroring in Radiate (redraws a structure shown with it)
			const radMirrorChk = q('.rv-set-rad-nomirror');
			if (radMirrorChk) {
				radMirrorChk.checked = this._radNoMirror;
				radMirrorChk.addEventListener('change', () => {
					this._radNoMirror = radMirrorChk.checked;
					if (this._rna?._algo === 'radiate' && !this._alnActive) {
						this._cancelAnimation(true);
						const saved = this._layoutAlgo;
						this._layoutAlgo = 'radiate';
						const rna = this._relayoutStructure(this._currentStructIdx);
						this._layoutAlgo = saved;
						if (rna) this._rna = rna;
						this._refreshView();
					}
				});
			}

			// Appearance tab: PNG export scale
			const pngIn = q('.rv-set-png'),
				pngVal = q('.rv-val-png');
			if (pngIn) {
				pngIn.value = this._pngScale;
				if (pngVal) pngVal.textContent = this._pngScale;
				pngIn.addEventListener('input', () => {
					this._pngScale = +pngIn.value || 2;
					if (pngVal) pngVal.textContent = this._pngScale;
				});
			}
			// Appearance tab: colour the backbone links by domain
			const domChk = q('.rv-set-domcolors');
			if (domChk) {
				domChk.checked = this._domainColors;
				domChk.addEventListener('change', () => this.setDomainColors(domChk.checked));
			}
			q('.rv-outline-add-sel').addEventListener('click', () => {
				if (!this.addDomainFromSelection()) this._showErrorDialog?.('Select the bases of the domain first (Ctrl+drag a box around them).');
			});
			// General tab: Leontis-Westhof pair-type symbols
			const ptChk = q('.rv-set-pairtypes');
			if (ptChk) {
				ptChk.checked = this._showPairTypes;
				ptChk.addEventListener('change', () => {
					this._showPairTypes = ptChk.checked;
					this._render();
				});
			}

			// Reset all settings to defaults
			const SETTINGS_DEFAULTS = {
				'--rv-base-radius': ['11', '.rv-set-radius', '.rv-val-radius', ''],
				'--rv-base-label-font-size': ['12', '.rv-set-lbl-font', '.rv-val-lbl-font', 'px'],
				'--rv-base-index-font-size': ['12', '.rv-set-idx-font', '.rv-val-idx-font', 'px'],
				'--rv-pair-annot-opacity': ['0.5', '.rv-set-pa-opac', '.rv-val-pa-opac', ''],
				'--rv-pair-annot-stroke-width': ['1.5', '.rv-set-pa-stroke', '.rv-val-pa-stroke', ''],
				'--rv-pair-annot-padding': ['16', '.rv-set-pa-pad', '.rv-val-pa-pad', ''],
				'--rv-helix-annot-opacity': ['0.5', '.rv-set-ha-opac', '.rv-val-ha-opac', ''],
				'--rv-helix-annot-padding': ['25', '.rv-set-ha-pad', '.rv-val-ha-pad', ''],
				'--rv-outline-width': ['25', '.rv-set-outline-w', '.rv-val-outline-w', ''],
			};
			const resetBtn = this._settingsPanel?.querySelector('.rv-settings-reset');
			if (resetBtn) {
				resetBtn.addEventListener('click', () => {
					for (const [cssVar, [defVal, sliderSel, lblSel, unit]] of Object.entries(SETTINGS_DEFAULTS)) {
						this._root.style.setProperty(cssVar, defVal + unit);
						const sl = q(sliderSel);
						if (sl) sl.value = defVal;
						const lb = q(lblSel);
						if (lb) lb.textContent = defVal;
					}
					// Reset color pickers
					const hCol = q('.rv-set-ha-color');
					if (hCol) {
						hCol.value = '#aff0a8';
						this._root.style.setProperty('--rv-helix-annot-color', '#aff0a8');
					}
					// Reset colormap stops, type, and NaN color to defaults
					this._setCmState('react', this._getDefaultShapeColorMap());
					this._applySettingsCM('react');
					this._setCmState('prob', this._getDefaultProbColorMap());
					if (this._probRec()) this._applySettingsCM('prob');
					// Reset General tab
					this._relaxedSequence = true;
					const relaxedChk = q('.rv-set-relaxed-seq');
					if (relaxedChk) relaxedChk.checked = true;
					this._showPairTypes = false;
					const ptChk2 = q('.rv-set-pairtypes');
					if (ptChk2) ptChk2.checked = false;
					this._domainColors = false;
					const domChk2 = q('.rv-set-domcolors');
					if (domChk2) domChk2.checked = false;
					this._syncOutlineTab();
					this._updateOutlineLegend();
					this._extMirror = false;
					const mirrorChk = q('.rv-set-ext-mirror');
					if (mirrorChk) mirrorChk.checked = false;
					this._radNoMirror = false;
					const radMirrorChk = q('.rv-set-rad-nomirror');
					if (radMirrorChk) radMirrorChk.checked = false;
					rerender();
				});
			}
			// Colour-scale editors (Reactivity and Probability tabs)
			q('.rv-set-nan').addEventListener('input', () => this._applySettingsCM('react'));
			for (const kind of Object.keys(_CM_KINDS)) {
				const pane = this._cmPane(kind);
				pane.querySelectorAll('.rv-cm-type-btn').forEach(btn => {
					btn.addEventListener('click', () => {
						this._cmState(kind).type = btn.dataset.type;
						pane.querySelectorAll('.rv-cm-type-btn').forEach(b => b.classList.toggle('rv--active', b === btn));
						this._applySettingsCM(kind);
					});
				});
				pane.querySelector('.rv-stop-add').addEventListener('click', () => {
					const stops = this._cmState(kind).stops;
					const last = stops[stops.length - 1];
					stops.push({ value: last ? last.value + 0.1 : 1, color: '#ff0000' });
					this._refreshStopsList(kind);
					this._applySettingsCM(kind);
				});
			}
		}
		// Colour-scale editor of the settings dialog. kind is 'react' (base reactivities, the
		// structure's colorMap) or 'prob' (base-pairing probabilities, pairProbColorMap).
		_cmPane(kind) { return this._settingsPanel.querySelector(`.rv-settings-pane[data-pane="${_CM_KINDS[kind].pane}"]`); }
		_cmState(kind) {
			const all = this._settingsPanel._cm || (this._settingsPanel._cm = {});
			return all[kind] || (all[kind] = { type: 'gradient', min: 0, stops: [] });
		}
		// Show colour map cm in the editor
		_setCmState(kind, cm) {
			const st = this._cmState(kind), pane = this._cmPane(kind);
			st.type = cm.type || 'gradient';
			st.min = cm.min ?? 0;
			st.stops = (cm.stops || []).map(s => ({ value: s.value, color: s.color }));
			pane.querySelectorAll('.rv-cm-type-btn').forEach(b => b.classList.toggle('rv--active', b.dataset.type === st.type));
			const nanIn = pane.querySelector('.rv-set-nan');
			if (nanIn) nanIn.value = cm.nanColor || '#999999';
			this._refreshStopsList(kind);
		}
		_refreshStopsList(kind = 'react') {
			const st = this._cmState(kind), { scale, step } = _CM_KINDS[kind];
			const list = this._cmPane(kind).querySelector('.rv-stops-list');
			list.innerHTML = '';
			st.stops.forEach((stop, idx) => {
				const row = document.createElement('div');
				row.className = 'rv-stop-row';
				row.innerHTML = `<input type="number" class="rv-stop-val" step="${step}" value="${+(stop.value * scale).toPrecision(6)}" min="0"${scale !== 1 ? ` max="${scale}" title="%"` : ''}>` + `<input type="color" value="${stop.color}" style="width:40px;height:24px;border:1px solid var(--rv-border,#d0d7de);border-radius:4px;cursor:pointer;padding:1px 2px">` + `<button class="rv-stop-del" title="Remove">✕</button>`;
				const [valIn, colIn, delBtn] = row.querySelectorAll('input, button');
				valIn.addEventListener('input', () => {
					st.stops[idx].value = (parseFloat(valIn.value) || 0) / scale;
					this._applySettingsCM(kind);
				});
				colIn.addEventListener('input', () => {
					st.stops[idx].color = colIn.value;
					this._applySettingsCM(kind);
				});
				delBtn.addEventListener('click', () => {
					if (st.stops.length > 2) {
						st.stops.splice(idx, 1);
						this._refreshStopsList(kind);
					}
					this._applySettingsCM(kind);
				});
				list.appendChild(row);
			});
		}
		// Read the editor and apply the colour map to the current structure only
		_applySettingsCM(kind = 'react') {
			const st = this._cmState(kind);
			const stops = st.stops.slice().sort((a, b) => a.value - b.value).map(s => ({
				value: s.value,
				color: s.color
			}));
			const colorMap = {
				type: st.type,
				min: st.min ?? (st.type === 'discrete' ? 0 : (stops[0]?.value ?? 0)),
				stops,
				nanColor: this._cmPane(kind).querySelector('.rv-set-nan')?.value,
			};
			if (kind === 'prob') {
				const rec = this._probRec();
				if (rec) rec.pairProbColorMap = this._normProbColorMap(colorMap);
				this._render();
				return;
			}
			const cm = normalizeColorMap({ colorMap });
			// Apply only to the current structure, colormaps are per-structure
			const idx = this._currentStructIdx ?? 0;
			if (this._structLayouts?.[idx]) this._structLayouts[idx].colorMap = cm;
			if (this._rna) this._rna.colorMap = cm;
			if (this._rna?.values && this._showColors) {
				this._updateLegend(cm);
				this._legend.style.display = 'block';
			}
			this._render();
		}
		// Forget every file picked / parsed for loading (upload panel open/close, canvas drop, clear())
		_resetPendingLoadState() {
			this._pendingStructures = [];
			this._pendingXmlData = [];
			this._pendingAnnotData = [];
			this._accumulatedDbFiles = [];
			this._accumulatedXmlFiles = [];
			this._accumulatedAnnotFiles = [];
			this._loadedStructsOrder = [];
			this._dbPreviewed = new Set(); // .db file names already parsed into _pendingStructures
			this._previewGen = (this._previewGen || 0) + 1; // Previews still running are discarded
		}
		_showUploadPanel() {
			if (!this._uploadPanel) return;
			this._resetPendingLoadState();
			this._upStatus.textContent = '';
			this._upStatus.className = 'rv-upload-status';
			this._upLoadBtn.disabled = true;
			// Clear browser file-input selections so stale picks from a previous
			// dialog session don't silently re-trigger on the next open
			for (const inp of [this._upFileDb, this._upFileXml, this._upFileAnnot]) if (inp) inp.value = '';
			for (const el of [this._upStructOrder, this._upLoadedStructWrap, this._upXmlOrder, this._upXmlTargetSection, this._upAnnotTargetSection])
				if (el) el.style.display = 'none';
			for (const el of [this._upStructOrderList, this._upLoadedStructList, this._upXmlOrderList, this._upXmlTargetList, this._upAnnotTargetList])
				if (el) el.innerHTML = '';
			this._uploadPanel.classList.add('rv-visible');
		}
		_hideUploadPanel() {
			this._uploadPanel?.classList.remove('rv-visible');
			// Clear all pending state so stale data never carries over to the next session
			this._resetPendingLoadState();
		}
		// A file input of the upload panel changed (picker or drop): add its files to the list for
		// that kind and preview only that kind. The input is cleared afterwards so a later change of
		// another input doesn't re-process these files (which used to undo reordering / removals).
		_onUploadInput(kind) {
			const [input, key, preview] = {
				db: [this._upFileDb, '_accumulatedDbFiles', () => this._previewDbFiles()],
				xml: [this._upFileXml, '_accumulatedXmlFiles', () => this._previewXmlFiles()],
				annot: [this._upFileAnnot, '_accumulatedAnnotFiles', () => this._previewAnnotFiles()],
			}[kind] || [];
			if (!input?.files?.length) return;
			this._upLoadBtn.disabled = true; // Re-enabled after preview completes
			this._upStatus.textContent = '';
			this._upStatus.className = 'rv-upload-status';
			for (const f of input.files) if (!this[key].some(e => e.name === f.name)) this[key].push(f);
			input.value = '';
			preview();
		}
		// Parse db files immediately so user can review and reorder before loading
		async _previewDbFiles() {
			const CHUNK = 8 * 1024 * 1024; // 8 MB per chunk
			// Parse a file by feeding it to a line-handler chunk by chunk,
			// never assembling the full text. Works for any file size.
			const parseFileChunked = (file, onLine) => new Promise((res, rej) => {
				let leftover = '';
				let offset = 0;
				// Streaming decoder: a multi-byte UTF-8 character split across two chunks is kept intact
				const dec = new TextDecoder();
				const readNext = () => {
					if (offset >= file.size) {
						leftover += dec.decode();
						if (leftover) onLine(leftover.replace(/\r$/, '')); // Final incomplete line
						return res();
					}
					const r = new FileReader();
					r.onload = () => {
						const text = leftover + dec.decode(r.result, { stream: true });
						const lines = text.split('\n');
						leftover = lines.pop(); // Last element may be incomplete
						for (const line of lines) onLine(line.replace(/\r$/, ''));
						offset += CHUNK;
						readNext();
					};
					r.onerror = () => rej(r.error);
					r.readAsArrayBuffer(file.slice(offset, offset + CHUNK));
				};
				readNext();
			});
			const readText = f => this._readFileText(f);
			const gen = this._previewGen;
			if (!this._dbPreviewed) this._dbPreviewed = new Set();
			// Files parsed earlier keep their records (and the user's ordering / removals) in
			// _pendingStructures, only newly added files are parsed and appended.
			const errors = [];
			const failed = new Set();
			for (const file of this._accumulatedDbFiles) {
				if (this._dbPreviewed.has(file.name)) continue;
				this._dbPreviewed.add(file.name);
				try {
					const isStockholm = /\.sto(?:ckholm)?$/i.test(file.name);
					const showLoad = msg => {
						if (this._loadingEl) { this._loadingEl.classList.add('rv-visible'); if (this._loadingEl_msg) this._loadingEl_msg.textContent = msg; }
					};
					const hideLoad = () => { if (this._loadingEl) this._loadingEl.classList.remove('rv-visible'); };
					if (isStockholm) showLoad('Reading file. Please wait...');
					const recs = isStockholm
						? await parseStockholmFileChunked(file, file.name, parseFileChunked, false, showLoad)
						: parseDbFile(await readText(file), file.name);
					hideLoad();
					if (gen !== this._previewGen) return []; // Panel was reset meanwhile
					if (!recs.length) throw new Error('no records found');
					this._pendingStructures.push(...recs.map(s => ({
						...s,
						_src: file.name
					})));
				} catch (e) {
					if (this._loadingEl) this._loadingEl.classList.remove('rv-visible');
					if (gen !== this._previewGen) return [];
					failed.add(file.name);
					this._dbPreviewed.delete(file.name);
					errors.push(`${file.name}: ${e.message || 'malformed dot-bracket file'}`);
				}
			}
			this._accumulatedDbFiles = this._accumulatedDbFiles.filter(f => !failed.has(f.name));
			this._renderStructOrder();
			this._upLoadBtn.disabled = this._pendingStructures.length === 0;
			if (this._upStatus) {
				if (errors.length && this._pendingStructures.length === 0) {
					this._upStatus.textContent = errors.join(' · ');
					this._upStatus.className = 'rv-upload-status rv--err';
				} else if (errors.length) {
					this._upStatus.textContent = `Warning: ${errors.join(' · ')}`;
					this._upStatus.className = 'rv-upload-status';
				} else {
					this._upStatus.textContent = '';
					this._upStatus.className = 'rv-upload-status';
				}
			}
			return errors;
		}
		// Render (or re-render) the reorderable structure list
		// Render the reorderable list of already-loaded structures shown in annotation-drop mode
		_renderLoadedStructOrder() {
			if (!this._upLoadedStructWrap || !this._upLoadedStructList) return;
			const structs = this._loadedStructsOrder;
			this._upLoadedStructWrap.style.display = structs.length ? 'block' : 'none';
			this._upLoadedStructList.innerHTML = '';
			structs.forEach((s, idx) => {
				const row = document.createElement('div');
				row.className = 'rv-struct-order-row';
				row.innerHTML = `<span class="rv-struct-order-idx">${idx + 1}</span>` + `<span class="rv-struct-order-lbl" title="${escHtml(s.label)}">${escHtml(s.label)}</span>` + `<div class="rv-struct-order-btns">` + `<button class="rv-struct-order-btn" ${idx === 0 ? 'disabled' : ''}>▲</button>` + `<button class="rv-struct-order-btn" ${idx === structs.length - 1 ? 'disabled' : ''}>▼</button>` + `<button class="rv-struct-order-btn" title="Remove">✕</button>` + `</div>`;
				const [upBtn, dnBtn, rmBtn] = row.querySelectorAll('.rv-struct-order-btn');
				upBtn.addEventListener('click', () => {
					if (idx > 0) {
						[structs[idx - 1], structs[idx]] = [structs[idx], structs[idx - 1]];
						this._renderLoadedStructOrder();
					}
				});
				dnBtn.addEventListener('click', () => {
					if (idx < structs.length - 1) {
						[structs[idx + 1], structs[idx]] = [structs[idx], structs[idx + 1]];
						this._renderLoadedStructOrder();
					}
				});
				rmBtn.addEventListener('click', () => {
					structs.splice(idx, 1);
					this._renderLoadedStructOrder();
				});
				this._upLoadedStructList.appendChild(row);
			});
		}
		_renderStructOrder() {
			if (!this._upStructOrderList) return;
			const structs = this._pendingStructures;
			this._upStructOrder.style.display = structs.length ? 'block' : 'none';
			this._upStructOrderList.innerHTML = '';
			structs.forEach((s, idx) => {
				const row = document.createElement('div');
				row.className = 'rv-struct-order-row';
				row.innerHTML = `<span class="rv-struct-order-idx">${idx + 1}</span>` + `<span class="rv-struct-order-lbl" title="${escHtml(s.label)}">${escHtml(s.label)}</span>` + `<span class="rv-struct-order-src">${escHtml(s._src)}</span>` + `<div class="rv-struct-order-btns">` + `<button class="rv-struct-order-btn" ${idx === 0 ? 'disabled' : ''}>▲</button>` + `<button class="rv-struct-order-btn" ${idx === structs.length - 1 ? 'disabled' : ''}>▼</button>` + `<button class="rv-struct-order-btn" title="Remove">✕</button>` + `</div>`;
				const [upBtn, dnBtn, rmBtn] = row.querySelectorAll('.rv-struct-order-btn');
				upBtn.addEventListener('click', () => {
					if (idx > 0) {
						[structs[idx - 1], structs[idx]] = [structs[idx], structs[idx - 1]];
						this._renderStructOrder();
					}
				});
				dnBtn.addEventListener('click', () => {
					if (idx < structs.length - 1) {
						[structs[idx + 1], structs[idx]] = [structs[idx], structs[idx + 1]];
						this._renderStructOrder();
					}
				});
				rmBtn.addEventListener('click', () => {
					structs.splice(idx, 1);
					// Also remove source file from accumulated list if no remaining structs from it
					const srcStillUsed = structs.some(s2 => s2._src === s._src);
					if (!srcStillUsed) this._accumulatedDbFiles = this._accumulatedDbFiles.filter(f => f.name !== s._src);
					this._upLoadBtn.disabled = structs.length === 0;
					this._renderStructOrder();
				});
				this._upStructOrderList.appendChild(row);
			});
		}
		// Remove all loaded structures and reset to an empty state
		clear() {
			this._cancelAnimation();
			this._exitAlnView();
			this._rna = null;
			this._structures = [];
			this._structLayouts = [];
			this._currentStructIdx = 0;
			this._scene.innerHTML = '';
			this._sel.clear();
			this._refreshSelUI();
			this._renderSeqView();
			this._structBar.innerHTML = '';
			if (this._pkPanelsEl) {
				this._pkPanelsEl.innerHTML = '';
				this._pkPanelsEl.style.display = 'none';
			}
			this._structWrap?.classList.remove('rv-visible');
			this._legend.style.display = 'none';
			this._palLegend.style.display = 'none';
			this._outlinePick = null;
			if (this._chkOutline) this._chkOutline.style.display = 'none';
			this._fitToolbar();
			this._updateOutlineBar();
			this._updateOutlineLegend();
			this._errEl.style.display = 'none';
			if (this._sbSeq) this._sbSeq.textContent = '';
			if (this._sbPairs) this._sbPairs.textContent = '';
			if (this._alnLegend) this._alnLegend.classList.remove('rv-visible');
			// Reset all pending/accumulated load state so a fresh load after clear()
			// is never blocked by stale reactivity, annotation, or file data.
			this._resetPendingLoadState();
		}
		// Remove only the currently displayed structure, keep all others
		_openManualDialog() {
			const panel = this._manualPanel;
			if (!panel) return;
			// Always query fresh, this guarantees we have live elements even after DOM tweaks
			const seqEl = panel.querySelector('.rv-manual-seq');
			const strEl = panel.querySelector('.rv-manual-struct');
			const nameEl = panel.querySelector('.rv-manual-name');
			const statusEl = panel.querySelector('.rv-manual-status');
			const loadBtn = panel.querySelector('.rv-manual-load');
			if (!seqEl || !strEl || !nameEl || !statusEl || !loadBtn) return;
			// Tear down old listeners from previous opens before re-attaching
			if (this._manualValidateFn) {
				seqEl.removeEventListener('input', this._manualValidateFn);
				strEl.removeEventListener('input', this._manualValidateFn);
			}
			// Reset field state
			seqEl.value = '';
			strEl.value = '';
			nameEl.value = '';
			statusEl.textContent = '';
			statusEl.style.color = '';
			loadBtn.disabled = true;
			const showErr = msg => {
				statusEl.textContent = msg;
				statusEl.style.color = 'var(--rv-error,#cf222e)';
				loadBtn.disabled = true;
			};
			const clearStatus = () => {
				statusEl.textContent = '';
				statusEl.style.color = '';
				loadBtn.disabled = false;
			};
			const validate = () => {
				const seq = seqEl.value.trim();
				const str = strEl.value.trim();
				if (!str) {
					loadBtn.disabled = true;
					statusEl.textContent = '';
					return;
				}
				if (seq && seq.length !== str.length) {
					showErr(`Length mismatch: sequence ${seq.length} nt, structure ${str.length} nt.`);
				} else {
					clearStatus();
				}
			};
			this._manualValidateFn = validate;
			seqEl.addEventListener('input', validate);
			strEl.addEventListener('input', validate);
			const close = () => {
				panel.style.display = 'none';
			};
			panel.querySelector('.rv-manual-x').onclick = close;
			panel.querySelector('.rv-manual-cancel').onclick = close;
			loadBtn.onclick = () => {
				const str = strEl.value.trim();
				const label = nameEl.value.trim() || `Structure ${(this._structures?.length || 0) + 1}`;
				if (!str) {
					showErr('No structure provided');
					return;
				}
				const seq = normalizeSeq(seqEl.value.trim()) || 'N'.repeat(str.length);
				if (seqEl.value.trim() && seq.length !== str.length) {
					showErr(`Sequence (${seq.length} nt) and structure (${str.length} nt) have different lengths.`);
					return;
				}
				// Bracket balance
				const balErr = checkBracketBalance(str, false); // false = also flag invalid chars
				if (balErr) {
					showErr(balErr);
					return;
				}
				close();
				this._pendingStructures = [{
					label,
					sequence: seq,
					structure: str
				}];
				this._loadFromFiles();
			};
			panel.style.display = 'block';
			seqEl.focus();
		}
		// Remove only the currently displayed structure, keep all others
		clearCurrent() {
			if (!this._rna || !this._structLayouts.length) return;
			if (this._structLayouts.length === 1) {
				this.clear();
				return;
			}
			const idx = this._currentStructIdx;
			this._structures.splice(idx, 1);
			this._structLayouts.splice(idx, 1);
			const nextIdx = Math.min(idx, this._structLayouts.length - 1);
			this._currentStructIdx = nextIdx;
			this._rna = this._structLayouts[nextIdx];
			this._buildStructSwitcher();
			this._buildPairAnnotLegend(this._rna.pairAnnotColorMap, this._rna?.isCovAnnot);
			this._updateStatusBar();
			if (this._rna.values) this._updateLegend(this._rna.colorMap);
			this._updateLegendVisibility();
			this._render();
			this.fit();
		}
		// Parse XML files immediately so user can review and reorder before loading
		async _previewXmlFiles() {
			const readText = f => this._readFileText(f);
			this._pendingXmlData = [];
			for (const file of this._accumulatedXmlFiles) {
				try {
					const recs = parseXmlReactivity(await readText(file));
					this._pendingXmlData.push(...recs.map(r => ({
						...r,
						_src: file.name
					})));
				} catch (_) {
					// Skip
				}
			}
			this._renderXmlOrder();
			// Enable Load when: 
			// (a) structures are queued 
			// (b) XML loaded and a structure is already displayed
			const xmlOnlyMode = this._pendingStructures.length === 0 && this._pendingXmlData.length > 0 && !!this._rna;
			if (xmlOnlyMode) {
				this._upLoadBtn.disabled = false;
				this._upStatus.textContent = '';
				this._upStatus.className = 'rv-upload-status';
				// Always use the reorderable list, never the checkbox target section.
				// Populate _loadedStructsOrder with matching structures (if not already
				// set by the canvas-drop handler which may have called us).
				if (!this._loadedStructsOrder?.length) {
					const xmlSeqs = new Set(this._pendingXmlData.map(r => normalizeSeq(r.sequence)));
					this._loadedStructsOrder = (this._structures?.length ? this._structures : []).filter(s => xmlSeqs.has(normalizeSeq(s.sequence || '')));
				}
				if (this._upXmlTargetSection) this._upXmlTargetSection.style.display = 'none';
				this._renderLoadedStructOrder();
			} else {
				if (this._upXmlTargetSection) this._upXmlTargetSection.style.display = 'none';
			}
		}
		async _previewAnnotFiles() {
			const readText = f => this._readFileText(f);
			this._pendingAnnotData = [];
			const errors = [],
				validFiles = [];
			for (const file of this._accumulatedAnnotFiles) {
				try {
					const text = await readText(file);
					const isHelixCov = /\.helixcov$/i.test(file.name);
					const isCov = !isHelixCov && /\.cov$/i.test(file.name);
					if (/\.dp$/i.test(file.name)) {
						this._pendingAnnotData.push({ filename: file.name, rawText: text, pairs: parseDpFile(text), isDp: true });
					} else if (isHelixCov) {
						const helices = parseHelixCovFile(text);
						this._pendingAnnotData.push({
							filename: file.name,
							rawText: text,
							helices,
							isHelixCov: true,
							pairs: []
						});
					} else if (!isCov && looksLikeLw(text)) {
						// RNApolis annotator / DSSR pair types (.csv, .json, .txt, ...)
						this._pendingAnnotData.push({
							filename: file.name,
							rawText: text,
							pairs: parseLwFile(text),
							isLw: true
						});
					} else {
						const pairs = isCov ? parseCovFile(text) : parsePairAnnotFile(text);
						this._pendingAnnotData.push({
							filename: file.name,
							rawText: text,
							pairs,
							isCov
						});
					}
					validFiles.push(file);
				} catch (e) {
					errors.push(`${file.name}: ${e.message}`);
				}
			}
			this._accumulatedAnnotFiles = validFiles;
			if (this._upStatus) {
				if (errors.length) {
					this._upStatus.textContent = errors.join(' · ');
					this._upStatus.className = 'rv-upload-status rv--err';
				} else if (this._pendingAnnotData.length) {
					const _nP = this._pendingAnnotData.filter(d => !d.isHelixCov).reduce((s, d) => s + (d.pairs?.length || 0), 0);
					const _nH = this._pendingAnnotData.filter(d => d.isHelixCov).reduce((s, d) => s + (d.helices?.length || 0), 0);
					const _msg = [_nP && `${_nP} pair${_nP!==1?'s':''}`, _nH && `${_nH} helix record${_nH!==1?'s':''}`].filter(Boolean).join(', ');
					this._upStatus.textContent = `${_msg} parsed.`;
					this._upStatus.className = 'rv-upload-status rv--ok';
				}
			}
			// Show structure target selector if annotations parsed and structure is loaded
			if (this._pendingAnnotData.length && this._rna) {
				this._renderAnnotTarget();
				this._upLoadBtn.disabled = false;
			}
			// Annotations picked together with new structures: loading stays possible
			else if (this._pendingStructures.length) this._upLoadBtn.disabled = false;
		}
		_renderAnnotTarget() {
			if (!this._upAnnotTargetSection || !this._upAnnotTargetList) return;
			const hasCov = this._pendingAnnotData.some(d => d.isCov || d.isHelixCov);
			const allStructs = this._structures?.length ? this._structures : this._rna ? [{
				label: this._rna._label || 'Structure',
				baseDisplay: this._rna.baseDisplay,
			}] : [];
			// .cov files only target Stockholm structures (those with baseDisplay), dot-plots the others
			const hasDp = this._pendingAnnotData.some(d => d.isDp);
			const structs = hasCov ? allStructs.filter(s => !!s.baseDisplay) : hasDp ? allStructs.filter(s => !s.baseDisplay) : allStructs;
			this._upAnnotTargetList.innerHTML = '';
			structs.forEach(s => {
				const origIdx = allStructs.indexOf(s);
				const row = document.createElement('label');
				row.className = 'rv-annot-target-row';
				// .cov: never pre-select, .tab: pre-select the current structure
				const checked = !hasCov && origIdx === this._currentStructIdx ? ' checked' : '';
				row.innerHTML = `<input type="radio" name="rv-annot-target" value="${origIdx}"${checked}>` + `<span class="rv-annot-target-idx">${origIdx + 1}</span>` + `<span class="rv-annot-target-lbl" title="${escHtml(s.label)}">${escHtml(s.label)}</span>`;
				this._upAnnotTargetList.appendChild(row);
			});
			this._upAnnotTargetSection.style.display = structs.length > 0 ? 'block' : 'none';
		}
		_renderXmlOrder() {
			if (!this._upXmlOrderList) return;
			const recs = this._pendingXmlData;
			this._upXmlOrder.style.display = recs.length ? 'block' : 'none';
			this._upXmlOrderList.innerHTML = '';
			recs.forEach((r, idx) => {
				const row = document.createElement('div');
				row.className = 'rv-struct-order-row';
				row.innerHTML = `<span class="rv-struct-order-idx">${idx + 1}</span>` + `<span class="rv-struct-order-lbl" title="${escHtml(r.id)}">${escHtml(r.id)}</span>` + `<span class="rv-struct-order-src">${escHtml(r._src)}</span>` + `<div class="rv-struct-order-btns">` + `<button class="rv-struct-order-btn" ${idx === 0 ? 'disabled' : ''}>▲</button>` + `<button class="rv-struct-order-btn" ${idx === recs.length - 1 ? 'disabled' : ''}>▼</button>` + `<button class="rv-struct-order-btn" title="Remove">✕</button>` + `</div>`;
				const [upBtn, dnBtn, rmBtn] = row.querySelectorAll('.rv-struct-order-btn');
				upBtn.addEventListener('click', () => {
					if (idx > 0) {
						[recs[idx - 1], recs[idx]] = [recs[idx], recs[idx - 1]];
						this._renderXmlOrder();
					}
				});
				dnBtn.addEventListener('click', () => {
					if (idx < recs.length - 1) {
						[recs[idx + 1], recs[idx]] = [recs[idx], recs[idx + 1]];
						this._renderXmlOrder();
					}
				});
				rmBtn.addEventListener('click', () => {
					recs.splice(idx, 1);
					const srcStillUsed = recs.some(r2 => r2._src === r._src);
					if (!srcStillUsed) this._accumulatedXmlFiles = this._accumulatedXmlFiles.filter(f => f.name !== r._src);
					this._renderXmlOrder();
				});
				this._upXmlOrderList.appendChild(row);
			});
		}
		async _loadFromFiles() {
			if (this._alnActive) this._exitAlnView();
			const readText = f => this._readFileText(f);
			const setStatus = (msg, cls = '') => {
				this._upStatus.textContent = msg;
				this._upStatus.className = 'rv-upload-status' + (cls ? ' ' + cls : '');
			};
			this._upLoadBtn.disabled = true;
			setStatus('Parsing files…');
			try {
				// Annotation-only mode, apply pair annotations to an existing structure
				if (this._pendingAnnotData.length > 0 && this._pendingStructures.length === 0 && this._pendingXmlData.length === 0) {
					if (!this._rna) throw new Error('No structure loaded to annotate.');
					const layouts = this._structLayouts?.length ? this._structLayouts : [this._rna];
					// In positional (canvas-drop) mode the two lists must be the same length
					if (this._loadedStructsOrder?.length > 0) {
						const nFiles = this._pendingAnnotData.length;
						const nStructs = this._loadedStructsOrder.length;
						if (nStructs !== nFiles) {
							const diff = Math.abs(nStructs - nFiles);
							throw new Error(`${nFiles} annotation file${nFiles !== 1 ? 's' : ''} but ` + `${nStructs} structure${nStructs !== 1 ? 's' : ''} selected - ` + `remove ${diff} ${nFiles > nStructs ? 'annotation file' : 'structure'}${diff !== 1 ? 's' : ''} from the list above before loading.`);
						}
					}
					// Validate and apply each annotation file
					let _lastAnnotLabel = 'structure';
					const _annotWarnings = [];
					for (let annotFileIdx = 0; annotFileIdx < this._pendingAnnotData.length; annotFileIdx++) {
						// Determine target structure:
						// Positional mode (canvas drop): file[i] goes to _loadedStructsOrder[i]
						// Radio mode (upload panel): all files go to the radio-selected structure
						let targetIdx;
						if (this._loadedStructsOrder?.length > 0) {
							const orderedStruct = this._loadedStructsOrder[annotFileIdx];
							targetIdx = orderedStruct ? (this._structures || []).indexOf(orderedStruct) : this._currentStructIdx;
							if (targetIdx < 0) targetIdx = this._currentStructIdx;
						} else {
							const checkedRadio = this._upAnnotTargetList?.querySelector('input[type=radio]:checked');
							targetIdx = checkedRadio ? parseInt(checkedRadio.value) : this._currentStructIdx;
						}
						const layout = layouts[targetIdx];
						if (!layout) throw new Error('Selected structure not found.');
						_lastAnnotLabel = this._structures?.[targetIdx]?.label || layout.label || 'structure';
						const warn = this._applyAnnotFile(targetIdx, this._pendingAnnotData[annotFileIdx]);
						if (warn) _annotWarnings.push(warn);
					}
					this._buildStructSwitcher();
					this._render();
					this.fit();
					setStatus([`Annotation applied to "${_lastAnnotLabel}".`, ..._annotWarnings].join(' · '), 'rv--ok');
					this._hideUploadPanel();
					return;
				}
				// Use pre-parsed structures (already ordered by user via the up and down buttons)
				let newStructures = this._pendingStructures.map(s => ({
					...s
				}));
				// XML-only mode: add reactivity to the already-loaded structures
				// Do not go through append or replace, just update values in-place.
				const isXmlOnly = newStructures.length === 0;
				let xmlOnlyTargetIdxs = null;
				if (isXmlOnly) {
					if (this._pendingXmlData.length === 0 || !this._rna) throw new Error('No structure records found');
					// Carry values + annotations from structLayouts (raw _structures[] doesn't have them).
					// Do not carry colorMap, let the top-level SHAPE default be applied correctly.
					const allExisting = this._snapshotStructures().map(s => ({ ...s, colorMap: undefined }));
					if (this._loadedStructsOrder?.length > 0) {
						// Canvas-drop positional mode: user reordered both lists, match by position.
						// Both lists must be the same length before loading.
						const nXml = this._pendingXmlData.length;
						const nStructs = this._loadedStructsOrder.length;
						if (nStructs !== nXml) {
							const diff = Math.abs(nStructs - nXml);
							throw new Error(`${nXml} reactivity file${nXml !== 1 ? 's' : ''} but ` + `${nStructs} structure${nStructs !== 1 ? 's' : ''} selected - ` + `remove ${diff} ${nXml > nStructs ? 'reactivity file' : 'structure'}${diff !== 1 ? 's' : ''} from the list above before loading.`);
						}
						const orderedIdxs = this._loadedStructsOrder.map(s => (this._structures || []).indexOf(s)).filter(i => i >= 0);
						xmlOnlyTargetIdxs = new Set(orderedIdxs);
						// Subset for the positional matcher, mutations propagate back to allExisting
						newStructures = orderedIdxs.map(i => allExisting[i]);
						var _xmlAllExisting = allExisting; // Restore after matching
					} else {
						const checkedIdxs = new Set(
							[...(this._upXmlTargetList?.querySelectorAll('input[type=checkbox]:checked') || [])].map(cb => parseInt(cb.value)));
						if (checkedIdxs.size === 0 && allExisting.length > 1) throw new Error('Select at least one structure to apply reactivity to');
						// Selected structure count must always equal the number of XML files
						const nXml = this._pendingXmlData.length;
						const nSel = checkedIdxs.size || allExisting.length;
						if (nSel !== nXml) {
							const diff = Math.abs(nSel - nXml);
							const verb = nSel > nXml ? 'Deselect' : 'Select';
							throw new Error(`${nXml} reactivity files but ${nSel} structure${nSel !== 1 ? 's' : ''} selected - ` + `${verb} ${diff} structure${diff !== 1 ? 's' : ''} to match.`);
						}
						xmlOnlyTargetIdxs = checkedIdxs.size > 0 ? checkedIdxs : new Set(allExisting.map((_, i) => i));
						newStructures = allExisting;
					}
				}
				// Match reactivity to structures
				if (this._pendingXmlData.length > 0) {
					const xmlRecs = this._pendingXmlData;
					if (xmlRecs.length === newStructures.length) {
						// Positional match, the user explicitly ordered both lists
						for (let i = 0; i < newStructures.length; i++) {
							const s = newStructures[i];
							const rec = xmlRecs[i];
							const normSeq = normalizeSeq(s.sequence);
							if (rec.sequence && rec.sequence !== normSeq) throw new Error(`Reactivity file's "${rec.id}" sequence does not match ` + `structure's "${s.label}" sequence`);
							if (rec.values.length !== s.sequence.length) throw new Error(`Reactivity length (${rec.values.length}) ≠ sequence length ` + `(${s.sequence.length}) for "${s.label}"`);
							s.values = rec.values;
						}
					} else {
						// Counts don't match, refuse to guess which file goes to which structure
						const diff = Math.abs(xmlRecs.length - newStructures.length);
						const verb = newStructures.length > xmlRecs.length ? 'Remove' : 'Add';
						throw new Error(`${xmlRecs.length} reactivity file${xmlRecs.length !== 1 ? 's' : ''} but ` + `${newStructures.length} structure${newStructures.length !== 1 ? 's' : ''} - ` + `${verb} ${diff} ${diff !== 1 ? 'entries' : 'entry'} so the counts match.`);
					}
				}
				// For XML-only: restore pre-load values on non-targeted structures.
				// Use structLayouts directly, null means no reactivity, no fallback to s.values
				// (which was just mutated by the XML matcher above).
				if (isXmlOnly && xmlOnlyTargetIdxs) {
					// In positional (canvas-drop) mode newStructures was the ordered subset,
					// switch back to the full allExisting list for the restore step.
					if (typeof _xmlAllExisting !== 'undefined') newStructures = _xmlAllExisting;
					newStructures = newStructures.map((s, i) => xmlOnlyTargetIdxs.has(i) ? s : {
						...s,
						values: this._structLayouts?.[i]?.values
					});
				}
				let allStructures, startIdx = 0;
				if (isXmlOnly) {
					// Reactivity added to existing structures, keep same tabs
					// Jump to the first structure that actually got reactivity
					allStructures = newStructures;
					startIdx = (xmlOnlyTargetIdxs?.size > 0) ? Math.min(...xmlOnlyTargetIdxs) : (this._currentStructIdx ?? 0);
				} else {
					const curSeq = this._rna ? normalizeSeq(this._rna.sequence) : null;
					const doAppend = curSeq !== null; // Allow any sequences to coexist as tabs
					if (doAppend) {
						const existing = this._snapshotStructures();
						allStructures = [...existing, ...newStructures];
						startIdx = existing.length; // Jump to first newly added structure
					} else {
						allStructures = newStructures;
					}
				}
				const hasReact = allStructures.some(s => s.values);
				const cfg = {
					sequence: allStructures[0].sequence,
					structures: allStructures,
					colorMap: hasReact ? this._getDefaultShapeColorMap() : undefined,
					_startIdx: startIdx,
				};
				const prevStructCount = this._structures?.length || 0; // For the "(appended)" status
				this.load(cfg);
				this._pendingStructures = [];
				this._accumulatedDbFiles = [];
				if (hasReact) {
					if (this._constructorConfig?.showColors !== false) {
						this._showColors = true;
						if (this._chkColors) this._chkColors.classList.add('rv--active');
					}
					// Only show the color legend if the structure now in focus has reactivity
					if (this._rna?.values && this._rna.colorMap?.stops?.length) {
						this._updateLegend(this._rna.colorMap);
						this._legend.style.display = 'block';
					} else {
						this._legend.style.display = 'none';
					}
					this._render();
				}
				// Apply annotation files loaded together with the structures (same path as annotation-only
				// loads, so .cov / .helixcov keep their covariation semantics)
				const annotWarnings = [];
				if (this._pendingAnnotData.length) {
					const checkedRadio = this._upAnnotTargetList?.querySelector('input[type=radio]:checked');
					const tIdx = checkedRadio ? parseInt(checkedRadio.value) : startIdx;
					const target = this._structLayouts?.[tIdx] ? tIdx : startIdx;
					for (const data of this._pendingAnnotData) {
						const warn = this._applyAnnotFile(target, data);
						if (warn) annotWarnings.push(warn);
					}
					this._render();
				}
				const parts = [`${allStructures.length} structure${allStructures.length > 1 ? 's' : ''} loaded`,
					isXmlOnly ? '(reactivity added)' : (prevStructCount > 0 && allStructures.length > prevStructCount ? '(appended)' : ''),
					hasReact && this._pendingXmlData.length ? `· reactivity matched` : '',
				].filter(Boolean);
				// A layout dropped together with its structure is applied once the structure is in
				if (this._pendingLayouts?.length) {
					const pend = this._pendingLayouts;
					this._pendingLayouts = null;
					for (const l of pend) {
						try {
							const msg = this.loadLayout(l.text);
							if (msg) annotWarnings.push(msg);
						} catch (e) {
							annotWarnings.push(`"${l.file.name}": ${e.message}`);
						}
					}
				}
				setStatus([parts.join(' '), ...annotWarnings].join(' · '), 'rv--ok');
				this._hideUploadPanel();
			} catch (err) {
				setStatus(err.message, 'rv--err');
				this._upLoadBtn.disabled = false;
				// Keep panel open and annotation data intact so the user can
				// pick a different target structure and try again without
				// re-dropping the file.
			}
		}
		_canonPctToColor(pct) {
			// User-adjustable stops: low (0%), mid (50%), high (100%)
			const lo = this._covCanonLow || '#d73027';
			const mi = this._covCanonMid || '#fee090';
			const hi = this._covCanonHigh || '#1a9850';
			const hexToRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
			const lerp = (a, b, t) => Math.round(a + (b - a) * t);
			const lerpRgb = (c1, c2, t) => c1.map((v, i) => lerp(v, c2[i], t));
			const t = Math.max(0, Math.min(100, pct)) / 100;
			const [rLo, gLo, bLo] = hexToRgb(lo);
			const [rMi, gMi, bMi] = hexToRgb(mi);
			const [rHi, gHi, bHi] = hexToRgb(hi);
			let r, g, b;
			if (t < 0.5) {
				[r, g, b] = lerpRgb([rLo, gLo, bLo], [rMi, gMi, bMi], t * 2);
			} else {
				[r, g, b] = lerpRgb([rMi, gMi, bMi], [rHi, gHi, bHi], (t - 0.5) * 2);
			}
			return `rgb(${r},${g},${b})`;
		}
		_applyCovCanonColoring() {
			const isStockholm = !!this._rna?.baseDisplay;
			if (this._covCanonMode) {
				if (isStockholm) {
					const pairCanonPct = this._rna.pairCanonPct;
					if (!pairCanonPct) return;
					const pkSet = this._buildPkSet(this._rna);
					const allStructPairs = getStructurePairSet(this._rna.structure || '');
					const nestedStructPairs = new Set([...allStructPairs].filter(k => !pkSet.has(k)));
					const nestedPairs = [],
						pkPairs = [];
					for (let ri = 0; ri < pairCanonPct.length; ri++) {
						const pct = pairCanonPct[ri];
						if (pct == null) continue;
						const rj = this._rna.pairs[ri];
						if (rj == null || rj <= ri) continue;
						const pk = pairKey(ri, rj);
						const entry = {
							i: ri,
							j: rj,
							category: 'canon',
							canonPct: pct
						};
						if (pkSet.has(pk)) pkPairs.push(entry);
						else if (nestedStructPairs.has(pk)) nestedPairs.push(entry);
					}
					for (const ps of (this._rna.pseudoPairs || [])) {
						if (ps.i < ps.j && pairCanonPct[ps.i] != null)
							pkPairs.push({
								i: ps.i,
								j: ps.j,
								category: 'canon',
								canonPct: pairCanonPct[ps.i]
							});
					}
					// Store in dedicated canon fields, never touch pairAnnotations
					if (nestedPairs.length) {
						const res = buildAnnotationArrays(nestedPairs, nestedStructPairs, 'canon', this._rna.label);
						for (const ann of res.annotArr)
							ann.color = this._canonPctToColor(pairCanonPct[ann.i] ?? 0);
						this._rna._canonAnnotations = res.annotArr;
					}
					this._rna._canonPkAnnotations = pkPairs.map(p => ({
						i: p.i,
						j: p.j,
						color: this._canonPctToColor(p.canonPct)
					}));
				}
				// Park the real pair colour map once, repeated calls must not overwrite it with null
				if (this._rna._savedPairAnnotColorMap == null) this._rna._savedPairAnnotColorMap = this._rna.pairAnnotColorMap;
				this._rna.pairAnnotColorMap = null;
				this._buildPairAnnotLegend(null, true);
			} else {
				this._rna._canonAnnotations = null;
				this._rna._canonPkAnnotations = null;
				const restored = this._rna._savedPairAnnotColorMap ?? null;
				this._rna.pairAnnotColorMap = restored;
				this._rna._savedPairAnnotColorMap = null;
				this._buildPairAnnotLegend(restored, !!restored);
			}
			this._render();
		}
		// Pair-annotation colour map of a layout as it is without % canonical colouring
		_origPairAnnotColorMap(l) {
			return l?._savedPairAnnotColorMap ?? l?.pairAnnotColorMap ?? null;
		}
		// Drop the % canonical colouring state from a layout, restoring its real pair colour map
		_clearCanonState(l) {
			if (!l) return;
			l.pairAnnotColorMap = this._origPairAnnotColorMap(l);
			l._savedPairAnnotColorMap = null;
			l._canonAnnotations = null;
			l._canonPkAnnotations = null;
		}
		// Draw the current layout: % canonical colouring (which renders) or pair legend + render
		_drawCurrent(fit = true) {
			const rna = this._rna;
			if (!rna) return;
			if (this._covCanonMode && (rna.pairCanonPct || rna.covRawPairs)) this._applyCovCanonColoring();
			else {
				this._buildPairAnnotLegend(rna.pairAnnotColorMap, rna.isCovAnnot);
				this._render();
			}
			if (fit) this.fit();
		}
		// Bring the drawing in line with the toggle state: rebuild when the SS-ends toggle and the
		// live layout (trimmed vs full) disagree, otherwise just draw.
		_refreshView({ fit = true } = {}) {
			const rna = this._rna;
			if (!rna) return;
			const ends = this._structures?.[this._currentStructIdx]?.ssEnds;
			if (ends && this._showSsEnds !== (rna.n === ends.fullStruct.length)) this._rebuildCurrentLayout();
			else this._drawCurrent(fit);
		}
		// Make `rna` the visible structure: per-structure toggles (indices, W, SS-ends), status bar,
		// value legend, then draw.
		_activateLayout(rna, { fit = true } = {}) {
			this._rna = rna;
			this._applyStructIndices(rna, this._lastConfig);
			this._updateStatusBar();
			if (rna.values) this._updateLegend(rna.colorMap);
			this._updateLegendVisibility();
			this._refreshView({ fit });
		}
		_buildPairAnnotLegend(colorMap, isCov = false) {
			if (!this._palLegend) return;
			const hasHelix = !!this._rna?.helixAnnotations?.length && !this._covCanonMode;
			// Canonical pairs gradient legend
			if (this._covCanonMode && isCov && !colorMap) {
				const lo = this._covCanonLow || '#d73027';
				const mi = this._covCanonMid || '#fee090';
				const hi = this._covCanonHigh || '#1a9850';
				this._palLegend.innerHTML =
					`<h4>% canonical pairs</h4>` +
					`<div style="height:10px;border-radius:4px;background:linear-gradient(to right,${lo},${mi},${hi});margin:4px 0 2px"></div>` +
					`<div style="display:flex;justify-content:space-between;font-size:11px;color:var(--rv-muted,#656d76)"><span>0%</span><span>50%</span><span>100%</span></div>`;
				this._palLegend.style.display = this._showPairAnnotations ? 'block' : 'none';
				return;
			}
			if (!colorMap?.length && !hasHelix) {
				this._palLegend.style.display = 'none';
				this._palLegend.innerHTML = '';
				return;
			}
			const rows = (colorMap || []).map(({
				key,
				color
			}) => `<div class="rv-pal-entry">` + `<span class="rv-pal-swatch" style="background:${escHtml(color)};border-color:${escHtml(color)}"></span>` + `<span class="rv-pal-key">${escHtml(key)}</span>` + `</div>`).join('');
			const _helixAnnotCol = getComputedStyle(this._root).getPropertyValue('--rv-helix-annot-color').trim() || '#aff0a8';
			const helixRow = hasHelix ? `<div class="rv-pal-entry">` + `<span class="rv-pal-swatch" style="background:${_helixAnnotCol};opacity:0.35;border-color:${_helixAnnotCol}"></span>` + `<span class="rv-pal-key">Helix-level</span></div>` : '';
			const legendTitle = isCov ? 'Covarying pairs' : 'Pair annotations';
			this._palLegend.innerHTML = `<h4>${legendTitle}</h4>${rows}${helixRow}`;
			this._palLegend.style.display = this._showPairAnnotations ? 'block' : 'none';
			requestAnimationFrame(() => this._scaleOverlays());
		}
		// Cycle through layout algorithms.
		// In Auto mode each structure is independently scored and the algorithm
		// with fewer overlapping base circles is used.
		toggleLayout() {
			const _curAlgo = this._structLayouts?.[this._currentStructIdx]?._algo ?? this._rna?._algo ?? this._lastPickedAlgo ?? 'radiate';
			const current = this._layoutAlgo === 'auto' ? _curAlgo : this._layoutAlgo;
			this._layoutAlgo = _LAYOUT_NEXT[current] || 'radiate';
			this._syncLayoutBtn(this._layoutAlgo);
			if (!this._lastConfig || !this._rna) return;
			this._cancelAnimation(true);
			const rna = this._relayoutStructure(this._currentStructIdx);
			if (rna) this._rna = rna;
			this._refreshView(); // Rebuilds the full layout when SS-ends are shown
		}
		// Recompute the coordinates of structure idx with the current layout algorithm, keeping
		// its data, annotations and runtime state. The live layout is the source of truth (it
		// carries user-applied values, colour maps and pair annotations that may not be in
		// _structures[]). With SS-ends shown it is in full-index space, so its trimmed-index base
		// is used instead. The result is trimmed-index, _refreshView() rebuilds the full layout.
		_relayoutStructure(idx) {
			const cfg = this._lastConfig || {};
			const s = this._structures?.[idx];
			const existing = this._structLayouts?.[idx] || this._rna;
			if (!existing) return null;
			const src = existing._base || existing;
			const rec = s || src;
			const vals = src.values ?? rec.values ?? cfg.values ?? null;
			const cm = src.colorMap ?? (rec.colorMap != null ? normalizeColorMap({ colorMap: rec.colorMap }) : normalizeColorMap(cfg));
			const pa = src.pairAnnotations || rec.pairAnnotations || cfg.pairAnnotations || null;
			const pacm = this._origPairAnnotColorMap(src) || normalizePairAnnotColorMap(rec.pairAnnotColorMap || cfg.pairAnnotColorMap);
			const ha = src.helixAnnotations || rec.helixAnnotations || null;
			const rna = this._computeLayout(rec.sequence, rec.structure, vals, cm, pa, pacm, ha,
				rec.baseDisplay || null, rec.positionLabels || null, rec.alnSeqs || null, rec.alnStruct || null, rec.alnLen || 0);
			this._copyLayoutAnnotations(src, rna);
			this._clearCanonState(rna); // Position-dependent canon caches are rebuilt on draw
			rna.pairAnnotColorMap = pacm;
			if (existing._toggleState) rna._toggleState = { ...existing._toggleState, layoutAlgo: rna._algo };
			if (s) this._structLayouts[idx] = rna;
			return rna;
		}
		// Sync the layout button label and color to `algo` ('radiate' or 'naview').
		// Always reflects the algorithm actually being rendered, regardless of whether
		// the internal _layoutAlgo is 'auto', 'naview', or 'radiate'.
		_syncLayoutBtn(algo) {
			if (!this._layoutBtn) return;
			// The button always shows the target (where clicking takes you), not the current state:
			// the cycle is Radiate, Extended Radiate, NAView
			const goingTo = _LAYOUT_NEXT[algo] || 'naview';
			const letter = this._layoutBtn.querySelector('.rv-layout-letter');
			const lbl = this._layoutBtn.querySelector('.rv-layout-lbl');
			if (letter) letter.textContent = _LAYOUT_LETTER[goingTo];
			if (lbl) lbl.textContent = _LAYOUT_NAME[goingTo];
			this._layoutBtn.title = `Switch to ${_LAYOUT_NAME[goingTo]} layout`;
			this._layoutBtn.classList.remove('rv--naview', 'rv--extradiate', 'rv--auto');
			if (algo === 'naview') this._layoutBtn.classList.add('rv--naview');
			if (algo === 'extradiate') this._layoutBtn.classList.add('rv--extradiate');
		}
		// Choose the layout with the fewest backbone crossings among Extended Radiate, Radiate and
		// NAView (in that order of preference), records the choice in _lastPickedAlgo and syncs
		// the button. autoLayoutTolerance = t allows a later layout t extra overlapping helix pairs
		// (about 4 crossings each) before it is preferred.
		_pickLayout(pairs, n) {
			const threshold = this._autoTolerance * 4;
			// Preference order: Extended Radiate, then Radiate, then NAView. Each later layout is
			// taken only when it has fewer crossings than the current best (beyond the tolerance).
			// Crossings over stretched lines do not count.
			const ext = drawRNAExtRadiate(pairs, n, -1.0, this._extMirror);
			let best = ext, bestAlgo = 'extradiate', sBest = this._scoreOverlaps(ext.coords, n, ext.stretched);
			if (sBest > threshold) {
				const rad = drawRNARadiate(pairs, n, -1.0, true, true, !this._radNoMirror);
				const sRad = this._scoreOverlaps(rad.coords, n);
				if (sRad + threshold < sBest) { best = rad; bestAlgo = 'radiate'; sBest = sRad; }
				const nav = drawRNANAView(pairs, n);
				const sNav = this._scoreOverlaps(nav.coords, n);
				if (sNav + threshold < sBest) { best = this._autoRotateLayout(nav); bestAlgo = 'naview'; sBest = sNav; }
			}
			this._lastPickedAlgo = bestAlgo;
			this._syncLayoutBtn(bestAlgo);
			return best;
		}
		// Rotate a NAView layout result so the structure fills the canvas as
		// large as possible after fit().
		//
		// Tries 180 candidate angles (every 2 degrees, the bounding-box has period pi
		// so this covers all distinct orientations) and keeps the angle that
		// maximises min(canvasW/W, canvasH/H). Falls back to minimising
		// max(W,H) when the canvas is not yet rendered.
		//
		// Both coords and loop-centre arrays are rotated so helix-rotation
		// interaction remains correct after the transform.
		_autoRotateLayout(result) {
			const n = result.coords.length;
			if (n < 2) return result;
			const cw = (this._svgEl?.clientWidth > 0) ? this._svgEl.clientWidth : 0;
			const ch = (this._svgEl?.clientHeight > 0) ? this._svgEl.clientHeight : 0;
			const scoreOf = (W, H) => (cw > 0 && ch > 0) ? Math.min(cw / W, ch / H) : 1 / Math.max(W, H);
			const STEPS = 180;
			let bestAngle = 0,
				bestScore = -Infinity;
			for (let a = 0; a < STEPS; a++) {
				const angle = (a / STEPS) * Math.PI;
				const cos = Math.cos(angle),
					sin = Math.sin(angle);
				let x0 = Infinity,
					x1 = -Infinity,
					y0 = Infinity,
					y1 = -Infinity;
				for (let i = 0; i < n; i++) {
					const rx = result.coords[i].x * cos - result.coords[i].y * sin;
					const ry = result.coords[i].x * sin + result.coords[i].y * cos;
					if (rx < x0) x0 = rx;
					if (rx > x1) x1 = rx;
					if (ry < y0) y0 = ry;
					if (ry > y1) y1 = ry;
				}
				const s = scoreOf((x1 - x0) || 1, (y1 - y0) || 1);
				if (s > bestScore) {
					bestScore = s;
					bestAngle = angle;
				}
			}
			if (bestAngle < 1e-4) return result;
			const cos = Math.cos(bestAngle),
				sin = Math.sin(bestAngle);
			return {
				...result,
				coords: result.coords.map(c => ({
					x: c.x * cos - c.y * sin,
					y: c.x * sin + c.y * cos,
				})),
				centers: result.centers.map(c => ({
					x: c.x * cos - c.y * sin,
					y: c.x * sin + c.y * cos,
				})),
			};
		}
		// Draw semi-transparent bounding boxes for significant helices (.helixcov)
		_renderHelixAnnotations(g, coords, n, baseR) {
			const anns = this._rna?.helixAnnotations;
			if (!anns?.length || !this._showPairAnnotations || this._covCanonMode) return;
			const cs = getComputedStyle(this._root);
			const pad = parseFloat(cs.getPropertyValue('--rv-helix-annot-padding')) || (baseR * 1.7);
			const helixColor = cs.getPropertyValue('--rv-helix-annot-color').trim() || '#aff0a8';
			const helixOpacity = parseFloat(cs.getPropertyValue('--rv-helix-annot-opacity')) || 0.5;
			const _helixHex = helixColor;
			for (const ann of anns) {
				const annPad = ann.padding ?? pad;
				for (const sh of (ann.subHelices || [])) {
					const p5 = sh.pos5p.filter(ri => ri >= 0 && ri < n);
					const p3 = sh.pos3p.filter(ri => ri >= 0 && ri < n);
					if (!p5.length || !p3.length) continue;
					const x1 = coords[p5[0]].x,
						y1 = coords[p5[0]].y;
					const x2 = coords[p3[0]].x,
						y2 = coords[p3[0]].y;
					const ixm = (coords[p5[p5.length - 1]].x + coords[p3[p3.length - 1]].x) / 2;
					const iym = (coords[p5[p5.length - 1]].y + coords[p3[p3.length - 1]].y) / 2;
					const oxm = (x1 + x2) / 2,
						oym = (y1 + y2) / 2;
					const cx = (oxm + ixm) / 2,
						cy = (oym + iym) / 2;
					const angle = Math.atan2(y2 - y1, x2 - x1) * 180 / Math.PI;
					const w = Math.hypot(x2 - x1, y2 - y1) + annPad * 2;
					const h = Math.hypot(ixm - oxm, iym - oym) + annPad * 2;
					const rx = Math.min(baseR * 0.6, w / 2, h / 2);
					const rect = document.createElementNS(NS, 'rect');
					rect.setAttribute('x', cx - w / 2);
					rect.setAttribute('y', cy - h / 2);
					rect.setAttribute('width', w);
					rect.setAttribute('height', h);
					rect.setAttribute('rx', rx);
					rect.setAttribute('ry', rx);
					const annColor = ann.color ?? _helixHex;
					const annOpacity = ann.opacity ?? helixOpacity;
					const annStrokeWidth = ann.strokeWidth ?? 1.5;
					rect.setAttribute('fill', annColor);
					rect.setAttribute('fill-opacity', String(annOpacity));
					rect.setAttribute('stroke', annColor);
					rect.setAttribute('stroke-opacity', '0.45');
					rect.setAttribute('stroke-width', String(annStrokeWidth));
					rect.setAttribute('transform', `rotate(${angle},${cx},${cy})`);
					g.appendChild(rect);
				}
			}
		}
		// Draw colored boxes behind each annotated base pair.
		//
		// Each annotation is an object with:
		// i (number): 0-indexed base position (lower of the pair)
		// j (number): optional partner (defaults to pairs[i])
		// color (string): hex color, use this or value
		// value (number): mapped through pairAnnotColorMap
		// opacity (number): fill opacity (default: 0.3)
		// strokeWidth (number): border thickness (default: 1.5)
		// padding (number): extra space around pair (default: 5 scene units)
		_renderPairAnnotations(g, coords, pairs, annotations, colorMap, baseR, masterOpacity = 1) {
			// Read CSS variable defaults (per-annotation fields override these)
			const cs = getComputedStyle(this._root);
			const defOpa = parseFloat(cs.getPropertyValue('--rv-pair-annot-opacity')) || 0.5;
			const defSW = parseFloat(cs.getPropertyValue('--rv-pair-annot-stroke-width')) || 1.5;
			const defPad = parseFloat(cs.getPropertyValue('--rv-pair-annot-padding')) || 5;
			for (const ann of annotations) {
				let i = ann.i,
					j = ann.j;
				// Resolve i/j silently, already validated at load time
				if (i != null && j != null) {
					if (pairs[i] !== j || pairs[j] !== i) continue;
				} else if (i != null) {
					j = pairs[i];
					if (j == null || j < 0) continue;
				} else if (j != null) {
					i = pairs[j];
					if (i == null || i < 0) continue;
				} else continue;
				if (i < 0 || i >= coords.length || j < 0 || j >= coords.length) continue;
				// Color resolution: direct color first, then key lookup, then the white fallback
				let color = ann.color;
				if (!color && ann.key != null && colorMap) {
					const entry = colorMap.find(e => e.key === ann.key);
					if (entry) color = entry.color;
				}
				if (!color) color = '#ffffff';
				const x1 = coords[i].x,
					y1 = coords[i].y;
				const x2 = coords[j].x,
					y2 = coords[j].y;
				const pad = ann.padding ?? defPad;
				const sw = ann.strokeWidth ?? defSW;
				const fopacity = (ann.opacity ?? defOpa) * masterOpacity;
				g.appendChild(this._mkPairAnnotRect(x1, y1, x2, y2, color, fopacity, sw, pad, baseR));
			}
		}
		// Validate a pairAnnotations array against the actual pairs of a structure.
		// Returns the first error string found, or null if everything is valid.
		// Called during load, before _render(), so _showError can be used safely.
		_validatePairAnnotations(annotations, pairs, n) {
			for (const ann of annotations) {
				const i = ann.i,
					j = ann.j;
				if (i == null && j == null) return 'pairAnnotations: each annotation must have at least i or j';
				if (i != null && j != null) {
					if (i < 0 || i >= n || j < 0 || j >= n) return `pairAnnotations: indices ${i} / ${j} out of range (sequence length ${n})`;
					if (pairs[i] !== j || pairs[j] !== i) return `pairAnnotations: bases ${i} and ${j} are not paired in this structure`;
				} else if (i != null) {
					if (i < 0 || i >= n) return `pairAnnotations: index ${i} out of range (sequence length ${n})`;
					if (pairs[i] < 0) return `pairAnnotations: base ${i} is unpaired in this structure`;
				} else {
					if (j < 0 || j >= n) return `pairAnnotations: index ${j} out of range (sequence length ${n})`;
					if (pairs[j] < 0) return `pairAnnotations: base ${j} is unpaired in this structure`;
				}
				// Key validation, must exist in the colormap
				if (ann.key != null) {
					if (!ann._colorMap && !ann.color); // Validated later with the actual colormap, skip here
				}
			}
			return null;
		}
		_validatePairAnnotationsWithMap(annotations, pairs, n, colorMap) {
			const base = this._validatePairAnnotations(annotations, pairs, n);
			if (base) return base;
			if (!colorMap) return null;
			for (const ann of annotations) {
				if (ann.key != null) {
					if (!colorMap.find(e => e.key === ann.key)) return `pairAnnotations: key '${ann.key}' not found in pairAnnotColorMap.`;
				}
			}
			return null;
		}
		// Pieces of the stretched backbone segment i (joining bases i and i + 1) that are free of
		// other structure, as [t0, t1] fractions along the segment. A base lying on the line, or a
		// backbone segment crossing it, opens a gap of `clearance` on each side. Gaps made by the
		// same domain are merged into one, so the thick line stops before the structure and
		// restarts after it instead of showing through its middle.
		_stretchedPieces(coords, pairs, i, n, clearance) {
			const P = coords[i], Q = coords[i + 1];
			const dx = Q.x - P.x, dy = Q.y - P.y;
			const L = Math.hypot(dx, dy);
			if (L < 1e-9) return [];
			const ux = dx / L, uy = dy / L;
			// Region [m, pm] of base k: the outermost pair enclosing k (the whole domain standing on
			// the exterior loop), or k itself for an unpaired exterior base
			const region = k => {
				let m = -1, pm = -1;
				if (pairs[k] >= 0) { m = Math.min(k, pairs[k]); pm = Math.max(k, pairs[k]); }
				for (let q = m < 0 ? k - 1 : m - 1; q >= 0; q--) if (pairs[q] > (pm < 0 ? k : pm)) { m = q; pm = pairs[q]; }
				return m < 0 ? [k, k] : [m, pm];
			};
			const gaps = [];
			const block = (t, half, k) => gaps.push({ t0: Math.max(0, (t - half) / L), t1: Math.min(1, (t + half) / L), r: region(k) });
			for (let k = 0; k < n; k++) {
				if (k === i || k === i + 1) continue;
				const px = coords[k].x - P.x, py = coords[k].y - P.y;
				const t = px * ux + py * uy;
				if (t <= 0 || t >= L) continue;
				const dist = Math.abs(px * uy - py * ux);
				if (dist < clearance) block(t, clearance, k);
			}
			for (let s = 0; s < n - 1; s++) {
				if (Math.abs(s - i) <= 1) continue;
				const A = coords[s], B = coords[s + 1];
				const rx = B.x - A.x, ry = B.y - A.y;
				const den = dx * ry - dy * rx;
				if (Math.abs(den) < 1e-9) continue;
				const t = ((A.x - P.x) * ry - (A.y - P.y) * rx) / den;
				const u = ((A.x - P.x) * dy - (A.y - P.y) * dx) / den;
				if (t > 0 && t < 1 && u > 0 && u < 1) block(t * L, clearance * 0.6, s);
			}
			if (!gaps.length) return [[0, 1]];
			gaps.sort((a, b) => a.t0 - b.t0);
			// Merge gaps that overlap, and gaps whose regions nest (the line runs behind the
			// structure between them)
			const nested = (r1, r2) => (r1[0] <= r2[0] && r2[1] <= r1[1]) || (r2[0] <= r1[0] && r1[1] <= r2[1]);
			const merged = [];
			for (const g of gaps) {
				const last = merged[merged.length - 1];
				if (last && (g.t0 <= last.t1 || nested(last.r, g.r))) {
					last.t1 = Math.max(last.t1, g.t1);
					if (g.r[1] - g.r[0] > last.r[1] - last.r[0]) last.r = g.r;
				} else merged.push({ ...g });
			}
			const pieces = [];
			let pos = 0;
			for (const g of merged) {
				if (g.t0 > pos) pieces.push([pos, g.t0]);
				pos = Math.max(pos, g.t1);
			}
			if (pos < 1) pieces.push([pos, 1]);
			// Slivers left between two structures that both sit over the line are dropped too, only
			// the ends that lead into the free line are kept at any length
			return pieces.filter(([t0, t1]) => (t1 - t0) * L > 1 && (t0 === 0 || t1 === 1 || (t1 - t0) * L >= BASE_PAIR_DISTANCE));
		}
		// Draws the stretched segment i as thick line pieces into group g
		_drawStretched(g, coords, i, n, baseR) {
			const P = coords[i], Q = coords[i + 1];
			for (const [t0, t1] of this._stretchedPieces(coords, this._rna.pairs, i, n, baseR * 1.8)) {
				const l = document.createElementNS(NS, 'line');
				l.setAttribute('class', 'rv-backbone rv--stretched');
				l.setAttribute('x1', P.x + (Q.x - P.x) * t0);
				l.setAttribute('y1', P.y + (Q.y - P.y) * t0);
				l.setAttribute('x2', P.x + (Q.x - P.x) * t1);
				l.setAttribute('y2', P.y + (Q.y - P.y) * t1);
				g.appendChild(l);
			}
		}
		_scoreOverlaps(coords, n, ignoreSegs = null) {
			// Signed area of triangle OAB (cross product of OA and OB)
			function cross2(ox, oy, ax, ay, bx, by) {
				return (ax - ox) * (by - oy) - (ay - oy) * (bx - ox);
			}
			// True iff segments (x1,y1)-(x2,y2) and (x3,y3)-(x4,y4) properly cross
			function segsCross(x1, y1, x2, y2, x3, y3, x4, y4) {
				const d1 = cross2(x3, y3, x4, y4, x1, y1);
				const d2 = cross2(x3, y3, x4, y4, x2, y2);
				const d3 = cross2(x1, y1, x2, y2, x3, y3);
				const d4 = cross2(x1, y1, x2, y2, x4, y4);
				return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
			}
			let count = 0;
			for (let i = 0; i < n - 1; i++) {
				if (ignoreSegs?.has(i)) continue;
				const x1 = coords[i].x,
					y1 = coords[i].y;
				const x2 = coords[i + 1].x,
					y2 = coords[i + 1].y;
				// j starts at i+2 so segments never share an endpoint
				for (let j = i + 2; j < n - 1; j++) {
					if (ignoreSegs?.has(j)) continue;
					if (segsCross(x1, y1, x2, y2, coords[j].x, coords[j].y, coords[j + 1].x, coords[j + 1].y)) count++;
				}
			}
			return count;
		}
		destroy() {
			window.removeEventListener('mousemove', this._boundMove);
			window.removeEventListener('mouseup', this._boundUp);
			window.removeEventListener('keydown', this._boundKeyDown);
			window.removeEventListener('keydown', this._boundAltCursor);
			window.removeEventListener('keyup', this._boundAltCursor);
			window.removeEventListener('blur', this._boundAltCursor);
			this._cancelAnimation();
			_liveViewers.delete(this);
			this._resizeObserver?.disconnect();
			this._root.remove();
		}
		// Legend
		_updateLegend(colorMap) {
			if (!colorMap) return;
			const {
				type = 'gradient', stops
			} = colorMap;
			if (!stops || !stops.length) return;
			// Title
			const h4 = this._legend.querySelector('h4');
			if (h4) {
				h4.textContent = colorMap.title || 'Reactivity';
				h4.style.display = colorMap.showTitle === false ? 'none' : '';
			}
			const minVal = type === 'discrete' ? (colorMap.min ?? 0) : stops[0].value;
			const maxVal = stops[stops.length - 1].value;
			const range = maxVal - minVal || 1;
			const pct = v => ((v - minVal) / range * 100).toFixed(1) + '%';
			// Gradient bar (never includes the NaN color)
			let gradCSS;
			if (type === 'discrete') {
				const parts = [];
				let fromVal = minVal;
				for (const stop of stops) {
					parts.push(`${stop.color} ${pct(fromVal)}`, `${stop.color} ${pct(stop.value)}`);
					fromVal = stop.value;
				}
				gradCSS = `linear-gradient(to right,${parts.join(',')})`;
			} else {
				gradCSS = `linear-gradient(to right,${stops.map(s => `${s.color} ${pct(s.value)}`).join(',')})`;
			}
			this._legendGrad.style.background = gradCSS;
			// Numeric labels
			const labelVals = type === 'discrete' ? [minVal, ...stops.map(s => s.value)] : stops.map(s => s.value);
			const allInt = labelVals.every(v => Number.isInteger(v));
			const fmt = v => allInt ? String(v) : parseFloat(v.toPrecision(3)).toString();
			this._legendLabels.innerHTML = labelVals.map((v, idx, arr) => {
				const p = ((v - minVal) / range * 100).toFixed(1);
				const base = 'position:absolute;white-space:nowrap;';
				const pos = idx === 0 ? `${base}left:0` : idx === arr.length - 1 ? `${base}right:0` : `${base}left:${p}%;transform:translateX(-50%)`;
				return `<span style="${pos}">${fmt(v)}</span>`;
			}).join('');
			// NaN swatch, shown as a separate row below the gradient
			if (this._legendNaN) {
				if (colorMap.nanColor) {
					this._legendNaN.style.display = 'flex';
					this._legendNaN.innerHTML = `<span class="rv-legend-nan-swatch" style="background:${colorMap.nanColor}"></span>` + `<span>NaN / missing</span>`;
				} else {
					this._legendNaN.style.display = 'none';
				}
			}
		}
		// Internal rendering
		_applyTransform() {
			const t = `translate(${this._vx},${this._vy}) scale(${this._vscale})`;
			this._scene.setAttribute('transform', t);
			this._rotRing.setAttribute('transform', t);
			this._selUI.setAttribute('transform', t);
			this._zoomLbl.textContent = Math.round(this._vscale * 100) + '%';
			if (this._sel.size) this._refreshSelUI(); // handles keep their on-screen size
		}
		_zoomBy(factor) {
			const cx = this._canvas.clientWidth / 2,
				cy = this._canvas.clientHeight / 2;
			const newScale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, this._vscale * factor));
			const actualF = newScale / this._vscale;
			this._vscale = newScale;
			this._vx = cx - actualF * (cx - this._vx);
			this._vy = cy - actualF * (cy - this._vy);
			this._applyTransform();
		}
		_clientToScene(ex, ey) {
			const rect = this._svgEl.getBoundingClientRect();
			return {
				x: (ex - rect.left - this._vx) / this._vscale,
				y: (ey - rect.top - this._vy) / this._vscale
			};
		}
		// Everything the inset panels are built from (never the layout coordinates): when none of it
		// changed since the last render, e.g. while a helix is dragged or rotated, the panels are
		// kept as they are instead of being rebuilt and laid out again (they stay still, like legends).
		_insetsUnchanged() {
			const r = this._rna;
			const cssText = (this._root?.style.cssText || '').replace(/--rv-inset-max-width:[^;]*;?/, '');
			const deps = [
				r, r.sequence, r.baseDisplay, r.pseudoPairs, r.ssConsPkPairs, r.ssConsFeatures, r.pairCanonPct,
				r.pairAnnotations, r.pairAnnotations?.length, r.pseudoCovAnnotations, r.pseudoHelixCovAnnotations,
				r.helixAnnotations, r._canonAnnotations, r._canonPkAnnotations, JSON.stringify(r.pairAnnotColorMap || null),
				this._showPairAnnotations, this._covCanonMode, this._useWeighting, this._showR3dInsets, this._showR3dLabels,
				this._root?.className, cssText, this._canvas?.clientWidth, this._canvas?.clientHeight,
			];
			const last = this._insetDeps;
			this._insetDeps = deps;
			return !!(last && this._pkPanelsEl?.children.length && deps.every((d, i) => d === last[i]));
		}
		// Outline mode: the backbone alone as one thick line, with coloured "domains" over it.
		// Domains live on the structure record (s.outlineDomains = [{name, ranges, color}]) so
		// they survive toggling the mode, structure switches and re-layouts. A domain covers one
		// or more ranges [{start, end}], which need not be contiguous (e.g. 34-50 and 90-105).
		// start/end are base numbers as shown by the index labels (alignment columns for
		// Stockholm, 1..n otherwise), inclusive. Domains are added by clicking two points on the
		// backbone (the "Add to" list sends the range to a new domain or an existing one) or from
		// the Outline tab of the settings window.
		setOutlineMode(on) {
			on = !!on;
			if (on === this._outlineMode) return;
			this._outlineMode = on;
			this._outlinePick = null;
			if (this._chkOutline) this._chkOutline.classList.toggle('rv--active', on);
			this._root.classList.toggle('rv--outline', on);
			if (this._tooltip) this._tooltip.style.display = 'none';
			if (on) this._syncOutlineColorInput();
			this._updateOutlineBar();
			this._updateOutlineLegend();
			if (!this._alnActive) this._render();
			this._syncOutlineTab();
		}
		getOutlineMode() { return this._outlineMode; }
		// Domains of the current structure: [{name, ranges: [{start, end}], start, end, color}]
		// (copies, start/end repeat the first range)
		getOutlineDomains() {
			return this._outlineDomains(false).map(d => ({ ...this._copyOutlineDomain(d), start: d.ranges[0].start, end: d.ranges[0].end }));
		}
		_copyOutlineDomain(d) { return { name: d.name, ranges: d.ranges.map(r => ({ ...r })), color: d.color, locked: !!d.locked }; }
		// Replace the current structure's domains
		setOutlineDomains(list) {
			const s = this._structures?.[this._currentStructIdx];
			if (!s) return;
			s.outlineDomains = [];
			for (const d of list || []) this.addOutlineDomain(d, false);
			this._outlineChanged();
		}
		clearOutlineDomains() { this.setOutlineDomains([]); }
		// Add a domain, missing fields get defaults (name "Domain #k", colour black, from the end of
		// the previous domain to the end of the RNA). Ranges are given as ranges: [[34, 50],
		// [90, 105]] (or {start, end} objects), or a single one as start/end. Positions are
		// clamped to the RNA. Returns the stored domain (null without a structure).
		addOutlineDomain(d = {}, refresh = true) {
			const s = this._structures?.[this._currentStructIdx];
			if (!s) return null;
			const doms = this._outlineDomains(true);
			const dom = this._normOutlineDomain(d, doms, s);
			doms.push(dom);
			this._outlineHistory.push({ dom });
			if (refresh) this._outlineChanged();
			return dom;
		}
		// Build a normalised domain for structure record `s`, given the domains already defined on it
		_normOutlineDomain(d, doms, s) {
			d = d && typeof d === 'object' ? d : {};
			const b = this._outlineBounds(s);
			const num = v => v !== null && v !== '' && v !== undefined && Number.isFinite(+v);
			const prevEnd = doms.length ? Math.max(...doms[doms.length - 1].ranges.map(r => r.end)) : null;
			let ranges = (Array.isArray(d.ranges) ? d.ranges : [])
				.map(r => Array.isArray(r) ? { start: r[0], end: r[1] } : (r && typeof r === 'object' ? { start: r.start, end: r.end } : null))
				.filter(r => r && num(r.start) && num(r.end))
				.map(r => ({ start: +r.start, end: +r.end }));
			if (!ranges.length) ranges = [{
				start: num(d.start) ? +d.start : (prevEnd != null && prevEnd < b.max ? prevEnd + 1 : b.min),
				end: num(d.end) ? +d.end : b.max,
			}];
			const dom = {
				name: d.name != null && String(d.name).trim() !== '' ? String(d.name) : `Domain #${doms.length + 1}`,
				ranges,
				color: /^#[0-9a-f]{6}$/i.test(d.color || '') ? d.color.toLowerCase() : '#000000',
				locked: !!d.locked,
			};
			this._clampOutlineDomain(dom, s);
			return dom;
		}
		// Add a range to domain i (default: from the end of its last range to the end of the RNA)
		addOutlineRange(i, start, end, refresh = true) {
			const dom = this._outlineDomains(false)[i];
			if (!dom) return null;
			const b = this._outlineBounds();
			const lastEnd = Math.max(...dom.ranges.map(r => r.end));
			const r = {
				start: Number.isFinite(+start) && start !== null ? +start : Math.min(b.max, lastEnd + 1),
				end: Number.isFinite(+end) && end !== null ? +end : b.max,
			};
			dom.ranges.push(r);
			this._clampOutlineDomain(dom);
			this._outlineHistory.push({ dom, range: r });
			if (refresh) this._outlineChanged();
			return dom;
		}
		// Undo: remove the most recent domain or range that still exists (added by clicking, from the
		// Settings dialog or the API), else the last range of the last domain, else the last domain
		_undoOutline() {
			const doms = this._outlineDomains(false);
			while (this._outlineHistory.length) {
				const { dom, range } = this._outlineHistory.pop();
				const i = doms.indexOf(dom);
				if (i < 0) continue;
				if (!range) return this.removeOutlineDomain(i);
				const k = dom.ranges.indexOf(range);
				if (k < 0) continue;
				return dom.ranges.length > 1 ? this.removeOutlineRange(i, k) : this.removeOutlineDomain(i);
			}
			const last = doms[doms.length - 1];
			if (last?.ranges.length > 1) this.removeOutlineRange(doms.length - 1, last.ranges.length - 1);
			else if (last) this.removeOutlineDomain(doms.length - 1);
		}
		// Remove range k of domain i (a domain keeps at least one range)
		removeOutlineRange(i, k) {
			const dom = this._outlineDomains(false)[i];
			if (!dom || dom.ranges.length < 2 || k < 0 || k >= dom.ranges.length) return;
			dom.ranges.splice(k, 1);
			this._outlineChanged();
		}
		removeOutlineDomain(i) {
			const doms = this._outlineDomains(false);
			if (i < 0 || i >= doms.length) return;
			doms.splice(i, 1);
			this._outlineChanged();
		}
		_outlineDomains(create) {
			const s = this._structures?.[this._currentStructIdx];
			if (!s) return [];
			if (!s.outlineDomains && create) s.outlineDomains = [];
			return s.outlineDomains || [];
		}
		// Base numbers of the drawn bases (as the index labels show them)
		_outlineLabels() {
			const r = this._rna;
			return r?.positionLabels || Array.from({ length: r?.n || 0 }, (_, i) => i + 1);
		}
		// Numbering limits of the whole RNA (the untrimmed one when single-stranded ends exist)
		_outlineBounds(s = this._structures?.[this._currentStructIdx]) {
			const full = s?.ssEnds?.fullPositionLabels || s?.positionLabels;
			if (full?.length) return { min: full[0], max: full[full.length - 1] };
			const n = s?.ssEnds?.fullStruct?.length || s?.structure?.length || this._rna?.n || 1;
			return { min: 1, max: n };
		}
		_clampOutlineDomain(dom, s) {
			const b = this._outlineBounds(s);
			for (const r of dom.ranges) this._clampOutlineRange(r, b);
		}
		_clampOutlineRange(r, b = this._outlineBounds()) {
			r.start = Math.min(b.max, Math.max(b.min, Math.round(r.start)));
			r.end = Math.min(b.max, Math.max(b.min, Math.round(r.end)));
			if (r.end < r.start) [r.start, r.end] = [r.end, r.start];
		}
		// Drawn index range [i0, i1] covered by one range of a domain in the current view, or null
		_outlineRange(r) {
			const labels = this._outlineLabels();
			let i0 = -1, i1 = -1;
			for (let i = 0; i < labels.length; i++) {
				if (labels[i] >= r.start && i0 < 0) i0 = i;
				if (labels[i] <= r.end) i1 = i;
			}
			return i0 >= 0 && i1 >= i0 ? [i0, i1] : null;
		}
		// Palette for domains made by clicking (the Outline tab defaults to black)
		static get OUTLINE_PALETTE() {
			return ['#e6194b', '#4363d8', '#3cb44b', '#f58231', '#911eb4', '#42d4f4', '#f032e6', '#9a6324',
				'#469990', '#bfef45', '#800000', '#000075', '#808000', '#fabed4', '#dcbeff', '#aaffc3'];
		}
		_outlineColor() { return this._outlineColorIn?.value || RFviewJS.OUTLINE_PALETTE[0]; }
		_syncOutlineColorInput() {
			if (this._outlineColorIn) this._outlineColorIn.value = RFviewJS.OUTLINE_PALETTE[this._outlineColorIdx % RFviewJS.OUTLINE_PALETTE.length];
		}
		_updateOutlineBar() {
			if (!this._outlineBar) return;
			this._outlineBar.classList.toggle('rv-visible', this._outlineMode && !!this._rna && !this._alnActive);
			const hint = this._outlineBar.querySelector('.rv-outline-hint');
			const doms = this._outlineDomains(false);
			if (this._outlineTarget && !doms.includes(this._outlineTarget)) this._outlineTarget = null;
			const target = this._outlineTarget;
			if (hint) hint.textContent = this._outlinePick
				? (target ? 'Click the end of the range (Esc cancels)' : 'Click the end of the domain (Esc cancels)')
				: (target ? 'Click the backbone where the range starts' : 'Click the backbone where a domain starts');
			// "Add to" list: rebuilt only when the domains change, so an open list is not closed
			const sel = this._outlineBar.querySelector('.rv-outline-target');
			if (sel) {
				const key = JSON.stringify(doms.map(d => d.name));
				if (sel._key !== key) {
					sel._key = key;
					sel.innerHTML = '<option value="-1">New domain</option>' + doms.map((d, i) => `<option value="${i}">${escHtml(d.name)}</option>`).join('');
				}
				sel.value = String(target ? doms.indexOf(target) : -1);
			}
			// The colour picker is for new domains only, an existing domain keeps its colour
			if (this._outlineColorIn) {
				this._outlineColorIn.disabled = !!target;
				this._outlineColorIn.title = target ? `Ranges added to ${target.name} take its colour` : 'Colour of the next domain';
			}
			const undo = this._outlineBar.querySelector('.rv-outline-undo');
			if (undo) undo.disabled = !doms.length;
		}
		_syncOutlineTab() {
			const p = this._settingsPanel;
			if (!p) return;
			const tab = p.querySelector('.rv-tab-outline');
			const show = this._outlineMode || this._domainColors;
			if (tab) tab.style.display = show ? '' : 'none';
			if (!show && tab?.classList.contains('rv--active')) p.querySelector('.rv-settings-tab[data-tab="appearance"]')?.click();
			if (show) this._refreshOutlineList();
		}
		// Everything that follows a change of the domain list
		_outlineChanged() {
			this._refreshOutlineList();
			this._updateOutlineLegend();
			this._updateOutlineBar();
			if ((this._outlineMode || this._domainColors) && !this._alnActive) this._renderSoon();
		}
		_cancelOutlinePick() {
			if (!this._outlinePick) return;
			this._outlinePick = null;
			this._updateOutlineBar();
			if (!this._alnActive) this._render();
		}
		_nearestBase(sx, sy) {
			const { coords, n, baseDisplay } = this._rna;
			let best = -1, bd = Infinity;
			for (let i = 0; i < n; i++) {
				if (baseDisplay?.[i]?.skip) continue;
				const d = (coords[i].x - sx) ** 2 + (coords[i].y - sy) ** 2;
				if (d < bd) { bd = d; best = i; }
			}
			return best;
		}
		// Click on the backbone (handled on mouseup: a helix drag re-renders before 'click' would fire):
		// first click sets the start base, second the end base
		_onOutlineClick(e) {
			if (!this._outlineMode || !this._rna || e.button !== 0) return;
			if (!this._mouseDownPt || Math.hypot(e.clientX - this._mouseDownPt.x, e.clientY - this._mouseDownPt.y) > 4) return; // A drag (pan / helix rotation)
			this._mouseDownPt = null;
			const p = this._clientToScene(e.clientX, e.clientY);
			const idx = this._nearestBase(p.x, p.y);
			if (idx < 0) return;
			if (!this._outlinePick) {
				this._outlinePick = { idx };
				this._updateOutlineBar();
				this._render();
				return;
			}
			const labels = this._outlineLabels();
			const a = this._outlinePick.idx;
			this._outlinePick = null;
			const start = labels[Math.min(a, idx)], end = labels[Math.max(a, idx)];
			const ti = this._outlineDomains(false).indexOf(this._outlineTarget);
			if (ti >= 0) { // "Add to" an existing domain
				this.addOutlineRange(ti, start, end);
				return;
			}
			this.addOutlineDomain({ start, end, color: this._outlineColor() });
			this._outlineColorIdx++;
			this._syncOutlineColorInput();
		}
		// Colour of the range being picked: the chosen domain's when adding to one
		_outlinePickColor() {
			return this._outlineTarget && this._outlineDomains(false).includes(this._outlineTarget) ? this._outlineTarget.color : this._outlineColor();
		}
		// Hovered base in outline mode: marker on it and its index in the tooltip (idx -1 hides both)
		_outlineHover(idx, e) {
			const el = this._outlineHoverEl;
			if (!this._rna || !el) return;
			if (idx < 0 || this._rotState || this._flipState || this._panStart) {
				el.style.display = 'none';
				this._tooltip.style.display = 'none';
				return;
			}
			const { coords, pairs, pseudoPairs, positionLabels } = this._rna;
			el.setAttribute('cx', coords[idx].x);
			el.setAttribute('cy', coords[idx].y);
			el.style.display = '';
			const lab = i => positionLabels?.[i] ?? (i + 1);
			let html = `<b>${lab(idx)}`;
			if (pairs[idx] !== -1) html += ` ↔ ${lab(pairs[idx])}`;
			const ps = pseudoPairs.find(p => p.i === idx || p.j === idx);
			if (ps) html += ` ↔ ${lab(ps.i === idx ? ps.j : ps.i)} (pk)`;
			html += '</b>';
			this._tooltip.innerHTML = html;
			this._tooltip.style.display = 'block';
			if (e) this._positionTooltip(e.clientX, e.clientY);
		}
		// While picking the end base: preview of the domain from the start base to the hovered base
		_refreshOutlinePreview(e) {
			const pv = this._outlinePreview;
			if (!pv || !this._outlinePick || !this._rna) return;
			pv.setAttribute('stroke', this._outlinePickColor());
			this._scene.querySelector('.rv-outline-marker')?.setAttribute('fill', this._outlinePickColor());
			if (!e) return;
			const p = this._clientToScene(e.clientX, e.clientY);
			const idx = this._nearestBase(p.x, p.y);
			if (idx < 0) return;
			const a = this._outlinePick.idx;
			pv.setAttribute('d', this._outlinePathD(Math.min(a, idx), Math.max(a, idx)));
		}
		// SVG path through the base centres a..b (broken at skipped alignment positions)
		_outlinePathD(a, b) {
			const { coords, baseDisplay } = this._rna;
			const skip = i => !!baseDisplay?.[i]?.skip;
			const f = v => +v.toFixed(2);
			let d = '', open = false, pts = 0, last = null;
			const move = (x, y) => { d += `M${f(x)} ${f(y)}`; open = true; pts = 1; last = [x, y]; };
			const line = (x, y) => { d += `L${f(x)} ${f(y)}`; pts++; last = [x, y]; };
			for (let i = a; i <= b; i++) {
				if (skip(i)) { open = false; continue; }
				if (open) line(coords[i].x, coords[i].y); else move(coords[i].x, coords[i].y);
			}
			if (pts === 1 && last) line(last[0], last[1]); // A single base: a dot (round caps)
			return d;
		}
		// Paths of the domains in the current view, one per range: each runs exactly from the centre
		// of its first base to the centre of its last base (later domains are drawn on top). [{d, color}]
		_outlineDomainPaths() {
			const out = [];
			for (const dom of this._outlineDomains(false)) {
				for (const rg of dom.ranges) {
					const r = this._outlineRange(rg);
					if (r) out.push({ d: this._outlinePathD(r[0], r[1]), color: dom.color });
				}
			}
			return out;
		}
		_outlineStyle() {
			const cs = getComputedStyle(this._root);
			return {
				width: parseFloat(cs.getPropertyValue('--rv-outline-width')) || 25,
				color: cs.getPropertyValue('--rv-outline-color').trim() || '#000000',
			};
		}
		_mkOutlinePath(d, stroke, width, cls) {
			const p = document.createElementNS(NS, 'path');
			p.setAttribute('class', cls);
			p.setAttribute('d', d);
			p.setAttribute('fill', 'none');
			p.setAttribute('stroke', stroke);
			p.setAttribute('stroke-width', width);
			p.setAttribute('stroke-linecap', 'round');
			p.setAttribute('stroke-linejoin', 'round');
			return p;
		}
		_renderOutline() {
			const { coords, n } = this._rna;
			const { width, color } = this._outlineStyle();
			const bg = this._gv('--rv-bg') || '#ffffff'; // Markers: theme background against the outline colour
			if (this._rotState || this._flipState) this._tooltip.style.display = 'none'; // Redraw during a helix drag
			const g = document.createElementNS(NS, 'g');
			g.setAttribute('class', 'rv-outline');
			this._scene.appendChild(g);
			this._outlinePreview = null;
			if (n) {
				g.appendChild(this._mkOutlinePath(this._outlinePathD(0, n - 1), color, width, 'rv-outline-bb'));
				for (const { d, color: c } of this._outlineDomainPaths()) g.appendChild(this._mkOutlinePath(d, c, width, 'rv-outline-dom'));
				// Domain being picked: preview path (updated on mouse move) and start marker
				this._outlinePreview = this._mkOutlinePath('', this._outlinePickColor(), width, 'rv-outline-preview');
				this._outlinePreview.setAttribute('stroke-opacity', '0.55');
				this._outlinePreview.style.pointerEvents = 'none';
				g.appendChild(this._outlinePreview);
				if (this._outlinePick) {
					const c = coords[this._outlinePick.idx];
					const m = document.createElementNS(NS, 'circle');
					m.setAttribute('class', 'rv-outline-marker');
					m.setAttribute('cx', c.x);
					m.setAttribute('cy', c.y);
					m.setAttribute('r', width * 1.4);
					m.setAttribute('fill', this._outlinePickColor());
					m.setAttribute('stroke', bg);
					m.setAttribute('stroke-width', Math.max(1.5, width * 0.25));
					m.style.pointerEvents = 'none';
					g.appendChild(m);
				}
				// Wide invisible stroke over the backbone that takes the clicks
				const hit = this._mkOutlinePath(this._outlinePathD(0, n - 1), '#000', Math.max(width * 3, 24), 'rv-outline-hit');
				hit.setAttribute('stroke-opacity', '0');
				hit.style.pointerEvents = 'stroke';
				hit.addEventListener('mouseup', e => this._onOutlineClick(e));
				hit.addEventListener('mousemove', e => { const q = this._clientToScene(e.clientX, e.clientY); this._outlineHover(this._nearestBase(q.x, q.y), e); });
				hit.addEventListener('mouseleave', () => this._outlineHover(-1));
				g.appendChild(hit);
				// Ends of every domain: drag one along the backbone to move that bound
				this._outlineDomains(false).forEach((dom, k) => dom.ranges.forEach((rg, kr) => {
					const r = this._outlineRange(rg);
					if (!r) return;
					[0, 1].forEach(end => {
						const c = coords[r[end]];
						const h = document.createElementNS(NS, 'circle');
						h.setAttribute('class', 'rv-outline-handle');
						h.setAttribute('data-dom', k);
						h.setAttribute('data-range', kr);
						h.setAttribute('data-end', end);
						h.setAttribute('cx', c.x);
						h.setAttribute('cy', c.y);
						h.setAttribute('r', width * 0.42);
						h.setAttribute('fill', bg);
						h.setAttribute('stroke', dom.color);
						h.setAttribute('stroke-width', Math.max(2, width * 0.18));
						g.appendChild(h);
					});
				}));
				// Marker of the hovered base (what a click would pick), with its index in the tooltip
				this._outlineHoverEl = document.createElementNS(NS, 'circle');
				this._outlineHoverEl.setAttribute('class', 'rv-outline-hover');
				this._outlineHoverEl.setAttribute('r', width * 1.1);
				this._outlineHoverEl.setAttribute('fill', bg);
				this._outlineHoverEl.setAttribute('stroke', color);
				this._outlineHoverEl.setAttribute('stroke-width', Math.max(1.5, width * 0.3));
				this._outlineHoverEl.style.pointerEvents = 'none';
				this._outlineHoverEl.style.display = 'none';
				g.appendChild(this._outlineHoverEl);
				// Invisible circle on every base: hovering shows the base, dragging a paired base rotates
				// or flips its helix (same handlers as in normal mode, via data-idx), a click picks it
				const hr = this._gvn('--rv-base-radius', BASE_R); // Base-sized, so neighbouring circles don't overlap
				const { pairs } = this._rna;
				const hoverNearest = e => { const q = this._clientToScene(e.clientX, e.clientY); this._outlineHover(this._nearestBase(q.x, q.y), e); };
				for (let i = 0; i < n; i++) {
					if (this._rna.baseDisplay?.[i]?.skip) continue;
					const c = document.createElementNS(NS, 'circle');
					c.setAttribute('class', 'rv-outline-base');
					c.setAttribute('data-idx', i);
					c.setAttribute('cx', coords[i].x);
					c.setAttribute('cy', coords[i].y);
					c.setAttribute('r', hr);
					c.setAttribute('fill', '#000');
					c.setAttribute('fill-opacity', '0');
					c.style.cursor = pairs[i] !== -1 ? 'grab' : 'crosshair';
					c.addEventListener('mouseup', e => this._onOutlineClick(e));
					c.addEventListener('mouseenter', hoverNearest);
					c.addEventListener('mousemove', hoverNearest);
					c.addEventListener('mouseleave', () => this._outlineHover(-1));
					g.appendChild(c);
				}
			}
			this._updateOutlineLegend();
			this._updateOutlineBar();
			requestAnimationFrame(() => this._scaleOverlays());
		}
		// Legend (upper right): colour box + name of each domain
		_updateOutlineLegend() {
			const el = this._outlineLegend;
			if (!el) return;
			const doms = ((this._outlineMode || this._domainColors) && this._rna && !this._alnActive) ? this._outlineDomains(false) : [];
			if (!doms.length) { el.style.display = 'none'; el.innerHTML = ''; return; }
			el.innerHTML = doms.map(d => `<div class="rv-outline-entry"><span class="rv-outline-swatch" style="background:${escHtml(d.color)}"></span><span class="rv-pal-key">${escHtml(d.name)}</span></div>`).join('');
			el.style.display = 'block';
		}
		// Outline tab of the settings window: one editable row per domain
		_refreshOutlineList() {
			const list = this._settingsPanel?.querySelector('.rv-outline-list');
			if (!list) return;
			list.innerHTML = '';
			const doms = this._outlineDomains(false);
			const b = this._outlineBounds();
			if (!doms.length) {
				const p = document.createElement('div');
				p.className = 'rv-outline-empty';
				p.textContent = `No domains yet. Click two points on the backbone, or add one here (bases ${b.min}–${b.max}).`;
				list.appendChild(p);
				return;
			}
			doms.forEach((dom, i) => {
				// First row: name, first range, colour, add-range and remove-domain buttons. Every
				// further range gets a row of its own below, with a button that removes it.
				const repaint = () => { if (this._domainColors && !this._outlineMode && !this._alnActive) this._renderSoon(); };
				dom.ranges.forEach((rg, k) => {
					const row = document.createElement('div');
					row.className = 'rv-outline-row';
					let start, end;
					const num = (key, title) => {
						const inp = document.createElement('input');
						inp.type = 'number'; inp.className = 'rv-stop-val'; inp.min = b.min; inp.max = b.max; inp.step = 1;
						inp.value = rg[key]; inp.title = `${title} base (${b.min}–${b.max})`;
						inp.addEventListener('input', () => { // Live, keeps the other end in place while typing
							const v = parseInt(inp.value, 10);
							if (!Number.isFinite(v)) return;
							rg[key] = Math.min(b.max, Math.max(b.min, v));
							repaint();
							if (this._outlineMode && !this._alnActive) this._renderSoon();
						});
						inp.addEventListener('change', () => { // Settle: clamp, order start <= end, show the stored values
							const v = parseInt(inp.value, 10);
							rg[key] = Number.isFinite(v) ? v : rg[key];
							this._clampOutlineRange(rg);
							start.value = rg.start; end.value = rg.end;
							if (this._outlineMode && !this._alnActive) this._renderSoon();
						});
						return inp;
					};
					start = num('start', 'Start'); end = num('end', 'End');
					const del = document.createElement('button');
					del.className = 'rv-stop-del';
					if (k === 0) {
						const name = document.createElement('input');
						name.type = 'text'; name.className = 'rv-outline-name'; name.value = dom.name; name.title = 'Domain name';
						name.addEventListener('input', () => { dom.name = name.value; this._updateOutlineLegend(); this._updateOutlineBar(); });
						const lock = document.createElement('button');
						lock.className = 'rv-stop-del rv-dom-lock';
						lock.textContent = dom.locked ? '\u{1F512}' : '\u{1F513}';
						lock.title = dom.locked ? 'Locked: moves as one block, and Unclutter leaves it alone' : 'Lock this domain';
						lock.addEventListener('click', () => {
							dom.locked = !dom.locked;
							this._renderSoon();
							this._refreshOutlineList();
						});
						const col = document.createElement('input');
						col.type = 'color'; col.value = dom.color; col.title = 'Domain colour';
						col.addEventListener('input', () => { dom.color = col.value; this._updateOutlineLegend(); repaint(); if (this._outlineMode && !this._alnActive) this._renderSoon(); });
						const add = document.createElement('button');
						add.className = 'rv-outline-addr'; add.title = 'Add another range to this domain'; add.textContent = '+';
						add.addEventListener('click', () => this.addOutlineRange(i));
						del.title = 'Remove this domain'; del.textContent = '−';
						del.addEventListener('click', () => this.removeOutlineDomain(i));
						row.append(name, start, end, lock, col, add, del);
					} else {
						const sub = document.createElement('span');
						sub.className = 'rv-outline-sub'; sub.textContent = `↳ range ${k + 1}`;
						const pad = document.createElement('span');
						pad.style.width = '30px'; pad.style.flexShrink = '0';
						const gap = document.createElement('span');
						gap.className = 'rv-outline-gap';
						del.title = 'Remove this range'; del.textContent = '−';
						del.addEventListener('click', () => this.removeOutlineRange(i, k));
						row.append(sub, start, end, gap, pad, gap.cloneNode(), del);
					}
					list.appendChild(row);
				});
			});
		}
		// SVG export of the outline view: backbone, domains and the domain legend
		_saveOutlineSVG(returnString) {
			const { coords, n } = this._rna;
			const { width, color } = this._outlineStyle();
			let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			for (let i = 0; i < n; i++) {
				minX = Math.min(minX, coords[i].x); minY = Math.min(minY, coords[i].y);
				maxX = Math.max(maxX, coords[i].x); maxY = Math.max(maxY, coords[i].y);
			}
			if (!n) { minX = minY = 0; maxX = maxY = 1; }
			const pad = 40 + width;
			let vbX = minX - pad, vbY = minY - pad, vbW = maxX - minX + 2 * pad, vbH = maxY - minY + 2 * pad;
			const exp = document.createElementNS(NS, 'svg');
			exp.setAttribute('xmlns', NS);
			const g = document.createElementNS(NS, 'g');
			g.setAttribute('class', 'rv-outline');
			exp.appendChild(g);
			if (n) g.appendChild(this._mkOutlinePath(this._outlinePathD(0, n - 1), color, width, 'rv-outline-bb'));
			const doms = this._outlineDomains(false);
			if (n) for (const { d, color: c } of this._outlineDomainPaths()) g.appendChild(this._mkOutlinePath(d, c, width, 'rv-outline-dom'));
			// Legend to the right of the structure, top aligned (same scale rule as the other legends)
			if (doms.length && !this._noLegend) {
				const LS = Math.max(1.0, Math.min(4, Math.max(Math.min(vbW, vbH) / 200, Math.max(vbW, vbH) / 800))) * 0.9;
				const LROW = 16 * LS, LSWW = 20 * LS, LSWH = 10 * LS, LFONT = 9 * LS, LPAD = 8 * LS;
				const longest = Math.max(...doms.map(d => d.name.length));
				const legW = LPAD + LSWW + 6 * LS + longest * LFONT * 0.62 + LPAD;
				const legX = maxX + pad, legY = minY;
				const lg = document.createElementNS(NS, 'g');
				lg.setAttribute('class', 'rv-outline-legend');
				doms.forEach((d, k) => {
					const y = legY + k * LROW;
					const rc = document.createElementNS(NS, 'rect');
					rc.setAttribute('x', legX + LPAD); rc.setAttribute('y', y);
					rc.setAttribute('width', LSWW); rc.setAttribute('height', LSWH);
					rc.setAttribute('rx', 2 * LS); rc.setAttribute('fill', d.color);
					rc.setAttribute('stroke', 'rgba(0,0,0,0.15)'); rc.setAttribute('stroke-width', LS * 0.5);
					const t = document.createElementNS(NS, 'text');
					t.setAttribute('x', legX + LPAD + LSWW + 6 * LS); t.setAttribute('y', y + LSWH / 2);
					t.setAttribute('dy', '0.35em'); t.setAttribute('font-family', 'Helvetica, Arial, sans-serif');
					t.setAttribute('font-size', LFONT); t.setAttribute('fill', '#1f2328');
					t.textContent = d.name;
					lg.append(rc, t);
				});
				exp.appendChild(lg);
				vbW = Math.max(vbW, legX + legW - vbX);
				vbH = Math.max(vbH, legY + doms.length * LROW + pad - vbY);
			}
			exp.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
			const scale = Math.min(1, 4000 / Math.max(vbW, vbH));
			exp.setAttribute('width', Math.round(vbW * scale));
			exp.setAttribute('height', Math.round(vbH * scale));
			const exportId = this._id || this._structures?.[this._currentStructIdx]?.label || this._rna?._label || 'RF_structure';
			const svgString = new XMLSerializer().serializeToString(exp);
			if (returnString) return svgString;
			const a = document.createElement('a');
			a.href = URL.createObjectURL(new Blob([svgString], { type: 'image/svg+xml' }));
			a.download = exportId.replace(/[^a-zA-Z0-9_\-\.]/g, '_') + '_outline.svg';
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			setTimeout(() => URL.revokeObjectURL(a.href), 1000);
		}
		_render() {
			if (!this._rna) return;
			this._updateProbLegend();
			this._scene.innerHTML = '';
			// Bases drawn on top of each other: counted in the status bar, marked in red
			const clashPairs = this._outlineMode || this._alnActive ? [] : this._clashPairs();
			this._lastClashes = clashPairs.length;
			const clashSet = clashPairs.length ? new Set(clashPairs.flatMap(c => [c[0], c[1]])) : null;
			// Keep the inset panels when nothing they show has changed
			const keepInsets = this._keepInsets = this._insetsUnchanged();
			if (this._pkPanelsEl && !keepInsets) {
				this._pkPanelsEl.innerHTML = '';
				this._pkPanelsEl.style.display = 'none';
				this._pkPanelsEl.style.width = '';
				this._pkPanelsEl.style.height = '';
				this._pkPanelsEl.style.flexDirection = '';
			}
			const {
				coords,
				pairs,
				pseudoPairs,
				sequence,
				n,
				values,
				colorMap
			} = this._rna;
			const g_bg = document.createElementNS(NS, 'g'); // White eraser circles
			const g_helix = document.createElementNS(NS, 'g'); // Helix cov boxes (deepest)
			const g_annot = document.createElementNS(NS, 'g'); // Pair annotation boxes
			const g_bb = document.createElementNS(NS, 'g');
			const g_bp = document.createElementNS(NS, 'g');
			const g_base = document.createElementNS(NS, 'g');
			const g_pk = document.createElementNS(NS, 'g'); // PK lines, above non-endpoint bases
			const g_pk_top = document.createElementNS(NS, 'g'); // PK endpoint bases, above PK lines
			const g_ss_labels = document.createElementNS(NS, 'g'); // SS_cons labels
			const g_end_labels = document.createElementNS(NS, 'g'); // 5'/3' labels, topmost
			// Stockholm structures use a different PK visualization (R3D arcs + mini panels)
			const isStockholm = !!(this._rna?.baseDisplay);
			// Layer order differs: Stockholm bonds go above bases, standard bonds go below bases
			if (isStockholm) {
				this._scene.append(g_bb, g_bg, g_helix, g_annot, g_base, g_bp, g_pk, g_pk_top, g_ss_labels, g_end_labels);
			} else {
				this._scene.append(g_bb, g_bg, g_helix, g_annot, g_bp, g_base, g_pk, g_pk_top, g_ss_labels, g_end_labels);
			}
			// Collect PK endpoint indices so their bases render on top of PK lines (non-Stockholm only)
			const pkEndpts = isStockholm ? new Set() : new Set(pseudoPairs.flatMap(ps => [ps.i, ps.j]));
			if (this._outlineMode) {
				// Outline mode: nothing but the backbone (and the coloured domains along it)
				this._renderOutline();
			} else {
				// Read configurable geometry from CSS variables
				const cs = getComputedStyle(this._root);
				const baseR = parseFloat(cs.getPropertyValue('--rv-base-radius')) || BASE_R;
				const idxOff = parseFloat(cs.getPropertyValue('--rv-base-index-offset')) || 26;
				const bgColor = cs.getPropertyValue('--rv-bg').trim() || '#ffffff';
				// Helix cov bounding boxes (behind everything)
				this._renderHelixAnnotations(g_helix, coords, n, baseR);
				// Pair annotation boxes
				if (this._showPairAnnotations) {
					if (this._rna.pairAnnotations?.length)
						this._renderPairAnnotations(g_annot, coords, pairs, this._rna.pairAnnotations, this._rna.pairAnnotColorMap, baseR);
					if (this._covCanonMode && this._rna._canonAnnotations?.length)
						this._renderPairAnnotations(g_annot, coords, pairs, this._rna._canonAnnotations, null, baseR);
				}
				// Precompute centroid + bounding radius
				// Used by both pseudoknot routing and index-label placement
				let cxS = 0,
					cyS = 0;
				for (let i = 0; i < n; i++) {
					cxS += coords[i].x;
					cyS += coords[i].y;
				}
				const centX = cxS / n,
					centY = cyS / n;
				let R = 0;
				for (let i = 0; i < n; i++) {
					R = Math.max(R, Math.hypot(coords[i].x - centX, coords[i].y - centY));
				}
				// Backbone, skip segments where either endpoint is a skipped alignment position.
				// A link bends through its rotation point, and is split in two when it crosses
				// a domain boundary so that each half carries its own domain colour.
				const hinges = this._rna?.hinges;
				const domCol = this._domainColorByIndex();
				const bbLine = (x1, y1, x2, y2, col) => {
					const l = this._mkSvgLine(x1, y1, x2, y2, 'rv-backbone');
					if (col) l.style.stroke = col; // inline, the .rv-backbone rule would win over an attribute
					g_bb.appendChild(l);
				};
				for (let i = 0; i < n - 1; i++) {
					const bd = this._rna?.baseDisplay;
					if (bd?.[i]?.skip || bd?.[i + 1]?.skip) continue;
					if (this._rna?.stretched?.has(i)) { this._drawStretched(g_bb, coords, i, n, baseR); continue; }
					const a = coords[i],
						b = coords[i + 1],
						hg = hinges?.get(i);
					const ca = domCol?.[i] || null,
						cb = domCol?.[i + 1] || null;
					if (!hg && ca === cb) bbLine(a.x, a.y, b.x, b.y, ca);
					else {
						const m = hg || { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
						bbLine(a.x, a.y, m.x, m.y, ca);
						bbLine(m.x, m.y, b.x, b.y, cb);
					}
				}
				// Rotation points, drawn on the link they belong to
				if (hinges)
					for (const [i, hg] of hinges) {
						if (i >= n - 1) continue;
						const c = document.createElementNS(NS, 'circle');
						c.setAttribute('class', 'rv-hinge');
						c.setAttribute('data-link', i);
						c.setAttribute('cx', hg.x);
						c.setAttribute('cy', hg.y);
						c.setAttribute('r', Math.max(3, baseR * 0.34));
						g_bb.appendChild(c);
					}
				// Helper to make a line element
				const dotR = this._gvn('--rv-noncanon-dot-r', 4.5);
				const mkLine = (x1, y1, x2, y2, cls) => this._mkSvgLine(x1, y1, x2, y2, cls);
				// Canonical base pairs (from bracket notation)
				// AU: single line
				// GC: two parallel lines (offset perpendicular to pair axis)
				// GU: single line + filled dot at midpoint
				// other: filled dot at midpoint
				const BP_OFFSET = 2.8; // Scene units between GC double-line centres
				// Leontis-Westhof pair types (RNApolis / DSSR), off unless toggled on
				const lwMap = (this._showPairTypes && !isStockholm && this._rna.lwPairs?.length) ?
					new Map(this._rna.lwPairs.map(q => [pairKey(q.i, q.j), q.lw])) : null;
				for (let i = 0; i < n; i++) {
					if (pairs[i] <= i) continue;
					const j = pairs[i];
					const x1 = coords[i].x,
						y1 = coords[i].y;
					const x2 = coords[j].x,
						y2 = coords[j].y;
					const dx = x2 - x1,
						dy = y2 - y1;
					const len = Math.hypot(dx, dy) || 1;
					const nx = -dy / len,
						ny = dx / len; // Unit normal to pair axis
					const b1 = sequence[i].toUpperCase(),
						b2 = sequence[j].toUpperCase();
					const isGC = (b1 === 'G' && b2 === 'C') || (b1 === 'C' && b2 === 'G');
					const isGU = (b1 === 'G' && b2 === 'U') || (b1 === 'U' && b2 === 'G') || (b1 === 'G' && b2 === 'T') || (b1 === 'T' && b2 === 'G');
					const isCanon = this._isCanonPair(b1, b2);
					const bondFrom = g_bp.childElementCount, probColor = this._probColor(i, j);
					const lw = lwMap?.get(pairKey(i, j)) || null;
					// A non-WC or non-canonical pair gets its edge symbol(s); canonical cWW
					// pairs keep the classic line / double-line / wobble-dot glyph.
					if (lw && !(lw === 'cWW' && isCanon)) {
						g_bp.appendChild(mkLine(x1, y1, x2, y2, 'rv-basepair'));
						this._mkLwSymbol(x1, y1, x2, y2, lw, baseR).forEach(el => g_bp.appendChild(el));
					} else if (isStockholm) {
						// Stockholm: canonical majority (by alignment) draws a line, non-canonical a dot
						const canonPct = this._rna.pairCanonPct?.[i] ?? null;
						this._mkStockholmBond(x1, y1, x2, y2, b1, b2, baseR, dotR, canonPct)
							.forEach(el => g_bp.appendChild(el));
					} else if (!isCanon) {
						if (this._relaxedSequence) {
							// Non-standard bases, render as single line instead of dot
							g_bp.appendChild(mkLine(x1, y1, x2, y2, 'rv-basepair'));
						} else {
							// Non-canonical, dot only at midpoint
							const ndot = document.createElementNS(NS, 'circle');
							ndot.setAttribute('class', 'rv-bp-noncanon');
							ndot.setAttribute('cx', (x1 + x2) / 2);
							ndot.setAttribute('cy', (y1 + y2) / 2);
							ndot.setAttribute('r', dotR);
							g_bp.appendChild(ndot);
						}
					} else if (isGC) {
						g_bp.appendChild(mkLine(x1 + nx * BP_OFFSET, y1 + ny * BP_OFFSET, x2 + nx * BP_OFFSET, y2 + ny * BP_OFFSET, 'rv-basepair'));
						g_bp.appendChild(mkLine(x1 - nx * BP_OFFSET, y1 - ny * BP_OFFSET, x2 - nx * BP_OFFSET, y2 - ny * BP_OFFSET, 'rv-basepair'));
					} else if (isGU) {
						g_bp.appendChild(mkLine(x1, y1, x2, y2, 'rv-basepair'));
						const dot = document.createElementNS(NS, 'circle');
						dot.setAttribute('class', 'rv-bp-dot');
						dot.setAttribute('cx', (x1 + x2) / 2);
						dot.setAttribute('cy', (y1 + y2) / 2);
						dot.setAttribute('r', dotR);
						g_bp.appendChild(dot);
					} else {
						// AU: single line
						g_bp.appendChild(mkLine(x1, y1, x2, y2, 'rv-basepair'));
					}
					// Base-pairing probability: the bond (lines and dot) takes the colour of its band
					if (probColor)
						for (let k = bondFrom; k < g_bp.childElementCount; k++) {
							const el = g_bp.children[k];
							if (el.tagName === 'line') el.style.stroke = probColor; else el.style.fill = probColor;
						}
				}
				// Annotated pairs that are not in the secondary structure (tertiary contacts):
				// dashed bond plus its symbol, so a 3D annotation file shows its full picture.
				if (lwMap) {
					const pkDrawn = this._buildPkSet(this._rna); // Already bonded as dashed pseudoknot lines
					for (const { i, j, lw } of this._rna.lwPairs) {
						if (i >= n || j >= n || pairs[i] === j) continue;
						if (this._rna.baseDisplay?.[i]?.skip || this._rna.baseDisplay?.[j]?.skip) continue;
						const bonded = pkDrawn.has(pairKey(i, j));
						// A canonical cWW pseudoknot pair keeps its plain dashed bond, just as a
						// canonical nested pair keeps its plain line
						if (bonded && lw === 'cWW' && this._isCanonPair(sequence[i], sequence[j])) continue;
						if (!bonded)
							g_bp.appendChild(mkLine(coords[i].x, coords[i].y, coords[j].x, coords[j].y, 'rv-lw-extra'));
						this._mkLwSymbol(coords[i].x, coords[i].y, coords[j].x, coords[j].y, lw, baseR)
							.forEach(el => g_bp.appendChild(el));
					}
				}
				// Per-base highlight boxes for covarying pseudoknot pairs
				// Gated on both pair-annotations and pseudoknots toggles
				if (this._showPairAnnotations && this._showPseudoknots !== false && !isStockholm && this._rna.pseudoCovAnnotations?.length) {
					const s = baseR * 2.4;
					for (const {
							i,
							j,
							color
						}
						of this._rna.pseudoCovAnnotations) {
						for (const pos of [i, j]) {
							const box = document.createElementNS(NS, 'rect');
							box.setAttribute('x', coords[pos].x - s / 2);
							box.setAttribute('y', coords[pos].y - s / 2);
							box.setAttribute('width', s);
							box.setAttribute('height', s);
							box.setAttribute('rx', s * 0.2);
							box.setAttribute('ry', s * 0.2);
							box.setAttribute('fill', color);
							box.setAttribute('fill-opacity', '0.25');
							box.setAttribute('stroke', color);
							box.setAttribute('stroke-width', '2');
							box.setAttribute('stroke-opacity', '0.8');
							g_annot.appendChild(box);
						}
					}
				}
				// Pseudoknot pairs, curved dashed arcs (non-Stockholm only, Stockholm uses mini helix panels)
				if (this._showPseudoknots !== false && !isStockholm) {
					this._drawPkArcs(g_pk, coords, pseudoPairs, cs);
				}
				// SS_cons_ feature annotations (gated on Labels toggle)
				if (isStockholm && this._showR3dLabels !== false && this._rna.ssConsFeatures && Object.keys(this._rna.ssConsFeatures).length)
					this._renderSsConsAnnotations(g_annot, g_ss_labels, coords, n, this._rna.ssConsFeatures, pairs, pseudoPairs, cs);
				// Stockholm PK visualization: R3D-style arcs + mini helix panels
				// Insets gated by I button, labels gated by L button independently
				if (isStockholm && (this._showR3dInsets !== false || this._showR3dLabels !== false)) {
					// Dedicated group for SS_cons arcs so L-button hiding doesn't affect pair annot boxes
					const g_ss_arcs = document.createElementNS(NS, 'g');
					this._scene.appendChild(g_ss_arcs);
					let stemOffset = 0;
					if (pseudoPairs?.length)
						stemOffset += this._renderPkStockholm(g_ss_arcs, g_ss_labels, coords, n, pseudoPairs, pairs, sequence, cs, false, null, stemOffset);
					if (this._rna.ssConsPkPairs)
						for (const [fn, featPairs] of Object.entries(this._rna.ssConsPkPairs))
							if (featPairs.length) {
								const label = fn.replace(/^SS_cons_/, '');
								stemOffset += this._renderPkStockholm(g_ss_arcs, g_ss_labels, coords, n, featPairs, pairs, sequence, cs, true, label, stemOffset);
							}
					if (keepInsets) this._pkPanelsEl.style.display = this._alnActive ? 'none' : 'flex';
					else if (stemOffset) this._schedulePkPanelLayout();
					// Hide insets panel if I button is off
					if (this._showR3dInsets === false && this._pkPanelsEl)
						this._pkPanelsEl.style.display = 'none';
					// Hide SS_cons arcs + labels if L button is off
					if (this._showR3dLabels === false) {
						g_ss_arcs.style.display = 'none';
						g_ss_labels.style.display = 'none';
					}
				}
				// Bases
				for (let i = 0; i < n; i++) {
					const grp = document.createElementNS(NS, 'g');
					grp.setAttribute('data-idx', i);
					if (this._sel.has(i)) grp.classList.add('rv-selected');
					if (this._showClashes && clashSet?.has(i)) grp.classList.add('rv-clash');
					// Dragging a paired base turns (or flips) its helix: say so with the pointer
					if (pairs[i] >= 0 && !this._sel.has(i)) grp.classList.add('rv-rotatable');
					const bd = this._rna.baseDisplay?.[i];
					const fillColor = this._nucFill(i) || ((this._showColors && values && colorMap?.stops?.length) ? valueToColor(values[i], colorMap) : null);
					if (!bd?.skip) {
						const circ = document.createElementNS(NS, 'circle');
						circ.setAttribute('class', 'rv-base-circle');
						circ.setAttribute('cx', coords[i].x);
						circ.setAttribute('cy', coords[i].y);
						circ.setAttribute('r', baseR);
						const lbl = document.createElementNS(NS, 'text');
						lbl.setAttribute('class', 'rv-base-label');
						lbl.setAttribute('x', coords[i].x);
						lbl.setAttribute('y', coords[i].y);
						if (fillColor) {
							circ.style.fill = fillColor;
							circ.style.stroke = 'rgba(0,0,0,0.18)';
							lbl.textContent = bd?.letter ?? (this._rna.sequence[i] || '?');
							lbl.style.fill = getContrastTextColor(fillColor);
							grp.append(circ, lbl);
						} else if (bd) {
							if (bd.letter !== null) {
								// Letter-only (Stockholm), white eraser goes to g_bg (behind annotations),
								// letter goes to g_base (in front of annotations)
								const er = this._mkEraserCircle(coords[i].x, coords[i].y, baseR, bgColor);
								er.setAttribute('class', 'rv-base-circle rv-eraser');
								er.style.pointerEvents = 'none';
								g_bg.appendChild(er); // Eraser behind annotation boxes
								// Invisible hit-target in g_base so _onMouseDown finds the base
								const hit = document.createElementNS(NS, 'circle');
								hit.setAttribute('class', 'rv-hit');
								hit.setAttribute('cx', coords[i].x);
								hit.setAttribute('cy', coords[i].y);
								hit.setAttribute('r', baseR * 1.5);
								hit.style.fill = 'transparent';
								hit.style.stroke = 'none';
								lbl.textContent = bd.letter;
								lbl.style.fill = bd.textColor;
								lbl.style.fontSize = (baseR * 3) + 'px';
								lbl.style.fontWeight = 'bold';
								grp.append(hit, lbl); // Hit-target + letter in front of annotation boxes
							} else {
								// Circle only, no letter
								circ.style.fill = bd.fillColor;
								circ.style.stroke = bd.strokeColor || '#111111';
								lbl.textContent = '';
								grp.append(circ, lbl);
							}
						} else {
							lbl.textContent = this._rna.sequence[i] || '?';
							grp.append(circ, lbl);
						}
					}
					// Position index shown even for skipped positions (keeps numbering aligned)
					if (this._showIndices && (i === 0 || (i + 1) % 10 === 0 || i === n - 1)) {
						// Outward direction = perpendicular to the local backbone tangent,
						// on the side away from the WC partner (paired) or centroid (unpaired).
						// This is always truly outside the helix/loop regardless of orientation.
						const prev = i > 0 ? coords[i - 1] : coords[i];
						const next = i < n - 1 ? coords[i + 1] : coords[i];
						const tx = next.x - prev.x;
						const ty = next.y - prev.y;
						let dx, dy;
						if (Math.hypot(tx, ty) < 0.5) {
							// Degenerate tangent, fall back to centroid direction
							dx = coords[i].x - centX;
							dy = coords[i].y - centY;
						} else {
							// Two perpendiculars to the backbone tangent
							const p1x = -ty,
								p1y = tx; // 90 degrees counter-clockwise
							const p2x = ty,
								p2y = -tx; // 90 degrees clockwise
							const partner = pairs[i];
							if (partner !== -1) {
								// Paired base: go to the side away from the WC partner
								const vpx = coords[partner].x - coords[i].x;
								const vpy = coords[partner].y - coords[i].y;
								const useP1 = (p1x * vpx + p1y * vpy) < 0;
								dx = useP1 ? p1x : p2x;
								dy = useP1 ? p1y : p2y;
							} else {
								// Unpaired base, go to the side away from the structure centroid
								const vcx = centX - coords[i].x;
								const vcy = centY - coords[i].y;
								const useP1 = (p1x * vcx + p1y * vcy) < 0;
								dx = useP1 ? p1x : p2x;
								dy = useP1 ? p1y : p2y;
							}
						}
						const d = Math.hypot(dx, dy) || 1;
						const idx = document.createElementNS(NS, 'text');
						idx.setAttribute('class', 'rv-base-index');
						idx.setAttribute('x', coords[i].x + (dx / d) * (baseR + idxOff));
						idx.setAttribute('y', coords[i].y + (dy / d) * (baseR + idxOff));
						idx.textContent = this._rna?.positionLabels?.[i] ?? (i + 1);
						grp.appendChild(idx);
					}
					grp.addEventListener('mouseenter', e => this._onBaseEnter(e, i));
					grp.addEventListener('mouseleave', () => {
						this._tooltip.style.display = 'none';
					});
					// PK endpoint bases go above PK lines, all others behind them
					(pkEndpts.has(i) ? g_pk_top : g_base).appendChild(grp);
				}
				// 5' and 3' end labels for Stockholm structures
				if (isStockholm && n > 0) {
					const endFSz = baseR * 2.5;
					const endOff = baseR + endFSz;
					const endFSzPx = endFSz + 'px';
					const isNaview = (this._rna._algo || this._layoutAlgo) === 'naview';
					const cxMid = (coords[0].x + coords[n - 1].x) / 2;
					const cyMid = (coords[0].y + coords[n - 1].y) / 2;
					[[0, "5′", 1, 1.0], [n - 1, "3′", n - 2, 1.2]].forEach(([idx, lbl, neighborIdx, offMult]) => {
						const cx = coords[idx].x, cy = coords[idx].y;
						let dx, dy;
						if (isNaview) {
							// NAView: offset away from adjacent base, reliable in radial layouts
							const nx = coords[neighborIdx]?.x ?? cx;
							const ny = coords[neighborIdx]?.y ?? cy;
							dx = cx - nx; dy = cy - ny;
						} else {
							// Radiate: offset away from midpoint between the two ends
							dx = cx - cxMid; dy = cy - cyMid;
						}
						const dist = Math.hypot(dx, dy) || 1;
						const t = document.createElementNS(NS, 'text');
						t.setAttribute('class', 'rv-base-label');
						t.setAttribute('x', cx + (dx / dist) * endOff * offMult);
						t.setAttribute('y', cy + (dy / dist) * endOff * offMult);
						t.setAttribute('dy', '0.35em');
						t.setAttribute('text-anchor', 'middle');
						t.setAttribute('font-weight', 'bold');
						t.style.fontSize = endFSzPx;
						t.style.fontWeight = 'bold';
						t.textContent = lbl;
						g_end_labels.appendChild(t);
					});
				}
			}
			if (this._alnBtn) {
				const alnOk = this._rna?.baseDisplay && (this._rna?.alnLen || 0) <= 5000;
				this._alnBtn.style.display = alnOk ? '' : 'none';
			}
			if (this._chkPk) this._chkPk.style.display =
				(!isStockholm && this._rna?.pseudoPairs?.length) ? '' : 'none';
			// I button: show only when ssConsFeatures has entries (Stockholm with insets)
			const hasR3dContent = isStockholm && !!(
				(this._rna?.ssConsFeatures && Object.keys(this._rna.ssConsFeatures).length) ||
				(this._rna?.ssConsPkPairs && Object.values(this._rna.ssConsPkPairs).some(p => p.length)) ||
				this._rna?.pseudoPairs?.length
			);
			if (this._chkR3dInsets) this._chkR3dInsets.style.display = hasR3dContent ? '' : 'none';
			if (this._chkR3dLabels) this._chkR3dLabels.style.display = hasR3dContent ? '' : 'none';
			// PA button: show only if annotations are present (any source, any structure type)
			const hasPairAnnot = !!(this._rna?.pairAnnotations?.length || this._rna?.helixAnnotations?.length || this._probRec());
			if (this._chkPAnnot) this._chkPAnnot.style.display = hasPairAnnot ? '' : 'none';
			// Reactivity button: show only for non-Stockholm with values loaded
			const hasReactivity = !isStockholm && !!(this._rna?.values);
			if (this._chkColors) this._chkColors.style.display = hasReactivity ? '' : 'none';
			if (this._chkSsEnds) this._chkSsEnds.style.display = this._rna?.ssEnds ? '' : 'none';
			if (this._chkOutline) this._chkOutline.style.display = this._rna ? '' : 'none';
			this._fitToolbar();
			if (this._alnLegend) {
				this._alnLegend.classList.toggle('rv-visible', !!this._rna?.baseDisplay && !this._alnActive);
				requestAnimationFrame(() => this._scaleOverlays());
			}
			// XML upload section: hide for Stockholm
			const xmlSection = this._root?.querySelector('.rv-upload-drop-xml')?.closest('.rv-upload-section');
			if (xmlSection) xmlSection.style.display = isStockholm ? 'none' : '';
			this._refreshSelUI();
			this._renderSeqView();
			this._updateOverlapStatus();
			this._updateLwLegend();
		}
		_saveSVG(returnString = false) {
			if (!this._rna) return returnString ? null : undefined;
			if (this._outlineMode) return this._saveOutlineSVG(returnString);
			const {
				coords,
				n,
				values,
				colorMap,
				pairAnnotations,
				pairAnnotColorMap
			} = this._rna;
			// Structure bounding box
			let minX = Infinity,
				minY = Infinity,
				maxX = -Infinity,
				maxY = -Infinity;
			for (let i = 0; i < n; i++) {
				minX = Math.min(minX, coords[i].x);
				minY = Math.min(minY, coords[i].y);
				maxX = Math.max(maxX, coords[i].x);
				maxY = Math.max(maxY, coords[i].y);
			}
			// Extend bounding box to include 5'/3' end labels (offset outside base positions)
			if (!!this._rna?.baseDisplay && n > 0) {
				const endFSz = BASE_R * 2;
				const endOff = BASE_R + endFSz;
				const labelRadius = endOff + endFSz;
				const cxMid = (coords[0].x + coords[n - 1].x) / 2;
				const cyMid = (coords[0].y + coords[n - 1].y) / 2;
				[[0, 1.0], [n - 1, 1.2]].forEach(([idx, offMult]) => {
					const cx = coords[idx].x, cy = coords[idx].y;
					const isNaview = (this._rna._algo || this._layoutAlgo) === 'naview';
					let dx, dy;
					if (isNaview) {
						const ni = idx === 0 ? 1 : n - 2;
						dx = cx - (coords[ni]?.x ?? cx); dy = cy - (coords[ni]?.y ?? cy);
					} else {
						dx = cx - cxMid; dy = cy - cyMid;
					}
					const dist = Math.hypot(dx, dy) || 1;
					const lx = cx + (dx / dist) * endOff * offMult;
					const ly = cy + (dy / dist) * endOff * offMult;
					minX = Math.min(minX, lx - labelRadius);
					minY = Math.min(minY, ly - labelRadius);
					maxX = Math.max(maxX, lx + labelRadius);
					maxY = Math.max(maxY, ly + labelRadius);
				});
			}
			const pad = 40;
			let vbX = minX - pad,
				  vbY = minY - pad;
			let vbW = maxX - minX + 2 * pad;
			let vbH = maxY - minY + 2 * pad;
			// Decide which legends to export
			const hasColorLegend = !this._noLegend && this._showColors && values && colorMap?.stops?.length;
			const hasHelixAnnot = !this._noLegend && this._showPairAnnotations && !this._covCanonMode && !!this._rna?.helixAnnotations?.length;
			const probEntries = this._noLegend ? [] : this._probLegendEntries();
			const hasPAnnotLegend = !this._noLegend && this._showPairAnnotations && ((pairAnnotColorMap?.length && this._rna.isCovAnnot) || hasHelixAnnot || probEntries.length > 0);
			const hasCanonLegend = !this._noLegend && this._covCanonMode && !!this._rna?.pairCanonPct;
			const hasAlnLegend = !this._noLegend && !!this._rna?.baseDisplay;
			// Legend scale, proportional to the plot area.
			// Use max of (shorter/200) and (longer/800) so wide single-stranded RNAs still get readable legends.
			const LS = Math.max(1.0, Math.min(4, Math.max(Math.min(vbW, vbH) / 200, Math.max(vbW, vbH) / 800))) * 0.9;
			const LX = 8 * LS;
			const LY = 6 * LS;
			const LROW = 16 * LS;
			const LSEP = 14 * LS;
			const LSWW = 20 * LS;
			const LSWH = 10 * LS;
			const LFONT = 9 * LS;
			const LFONT_SM = 8 * LS;
			// Colormap legend geometry (no background box)
			const clStops = hasColorLegend ? colorMap.stops : [];
			const clMax = hasColorLegend ? clStops[clStops.length - 1].value : 1;
			// min-width ensures the NaN swatch + label always fit (approx. 45 x LS units needed)
			const clW = Math.max(140, vbW * 0.1225, 45 * LS);
			const clGradH = 10 * LS;
			const clLblH = 14 * LS;
			const clNaNH = colorMap?.nanColor ? LROW : 0;
			const clH = LY + clGradH + clLblH + clNaNH + LY;
			// Pair-annot legend geometry (no background box)
			const _helixLegColor = getComputedStyle(this._root).getPropertyValue('--rv-helix-annot-color').trim() || '#aff0a8';
			const _helixEntry = hasHelixAnnot ? [{
				key: 'Helix-level',
				color: _helixLegColor,
				isHelix: true
			}] : [];
			const paEntries = hasPAnnotLegend ? [...((pairAnnotColorMap?.length && this._rna.isCovAnnot) ? pairAnnotColorMap : []), ..._helixEntry, ...probEntries] : [];
			const paH = LY + paEntries.reduce((n, e) => n + (e.rows || 1), 0) * LROW + LY;
			// Stockholm alignment legend geometry
			const ALN_CIRC = [{
				fill: '#cc0000',
				label: '≥97%'
			}, {
				fill: '#111111',
				label: '≥90%'
			}, {
				fill: '#888888',
				label: '≥75%'
			}, {
				fill: '#ffffff',
				label: '≥50%'
			}, ];
			const ALN_LETT = [{
				color: '#cc0000',
				label: '≥97%'
			}, {
				color: '#111111',
				label: '≥90%'
			}, {
				color: '#888888',
				label: '≥75%'
			}, ];
			const alCR = LSWH * 0.5; // Circle radius
			const alLblW = 32 * LS; // Estimated label text width
			const alCol1W = alCR * 2 + LX + alLblW;
			const alCol2W = LFONT * 1.4 + LX + alLblW;
			const alW = alCol1W + 2 * LX + alCol2W;
			const alH = LY + ALN_CIRC.length * LROW + LROW * 0.6 + 2 * LROW + 2 * LY +
				(hasCanonLegend ? LROW * 0.5 + LFONT_SM + LROW * 0.8 + LROW + LY : 0);
			// Extra vertical space for legends row
			const lgndH2 = (hasColorLegend || hasPAnnotLegend || hasAlnLegend || hasCanonLegend) ? Math.max(hasColorLegend ? clH : 0, hasPAnnotLegend ? paH : 0, hasAlnLegend ? alH : 0) + LSEP : 0;
			vbH += lgndH2;
			// Extend viewBox width if legends would overflow the structure bounds
			if (hasColorLegend && vbW < clW + 2 * pad) vbW = clW + 2 * pad;
			// Combined width of aln + pa legends (placed side by side)
			const paLblW = 52 * LS; // Enough for 'Non-canonical' + swatch
			const paW = hasPAnnotLegend ? LSWW + LX * 0.8 + paLblW : 0;
			const totalLgndW = 2 * pad + (hasAlnLegend ? alW + (hasPAnnotLegend ? 2 * LX : 0) : 0) + paW;
			if ((hasAlnLegend || hasPAnnotLegend) && vbW < totalLgndW) vbW = totalLgndW;
			// SVG always uses the canonical light-theme palette
			// Independent of whatever CSS theme is currently applied to the viewer.
			// Read actual current theme values from computed CSS
			const _cs = getComputedStyle(this._root);
			const _gv = p => _cs.getPropertyValue(p).trim();
			const _gvn = (p, def) => parseFloat(_gv(p)) || def;
			const C = {
				bg: _gv('--rv-bg') || '#ffffff',
				surface: _gv('--rv-surface') || '#f6f8fa',
				border: _gv('--rv-border') || '#d0d7de',
				backbone: _gv('--rv-backbone') || '#1f2328',
				backboneWidth: _gvn('--rv-backbone-width', 2),
				basepair: _gv('--rv-basepair') || '#1f2328',
				basepairWidth: _gvn('--rv-basepair-width', 2.2),
				pseudopair: _gv('--rv-pseudopair') || '#1f2328',
				pseudopairWidth: _gvn('--rv-pseudopair-width', 2),
				baseFill: _gv('--rv-base-fill') || '#eaeef2',
				baseStroke: _gv('--rv-base-stroke') || '#1f2328',
				baseStrokeWidth: _gvn('--rv-base-stroke-width', 2),
				baseText: _gv('--rv-base-label-color') || '#1f2328',
				labelFont: this._rna?.baseDisplay ? _svgFont(_gv('--rv-base-label-font')) : (_gv('--rv-base-label-font') || 'monospace'),
				indexFont: _gv('--rv-base-index-font') || 'monospace',
				muted: _gv('--rv-muted') || '#656d76',
			};
			const baseR = BASE_R;
			// Font sizes, read from CSS, scaled up for SVG resolution
			const labelFSz = _gvn('--rv-base-label-font-size', 13) * 1.6;
			const indexFSz = _gvn('--rv-base-index-font-size', 12) * 1.6;
			const rawLSz = indexFSz / 1.6; // Unscaled, matches canvas font-size
			const labelColor = C.baseText;
			const indexColor = C.muted;
			// Build SVG
			const exp = document.createElementNS(NS, 'svg');
			exp.setAttribute('viewBox', `${vbX} ${vbY} ${vbW} ${vbH}`);
			const maxPx = 4000;
			const scale = Math.min(1, maxPx / Math.max(vbW, vbH));
			exp.setAttribute('width', Math.round(vbW * scale));
			exp.setAttribute('height', Math.round(vbH * scale));
			// Stylesheet (user units, scales with circles)
			const st = document.createElementNS(NS, 'style');
			st.textContent = [`.rv-backbone  {stroke:${C.backbone};stroke-width:${C.backboneWidth};fill:none;stroke-linecap:round}`, `.rv-backbone.rv--stretched{stroke-width:${_gvn('--rv-backbone-stretch-width', 6)}}`, `.rv-basepair  {stroke:${C.basepair};stroke-width:${C.basepairWidth};fill:none;stroke-linecap:round}`, `.rv-bp-dot    {fill:${C.basepair};stroke:none}`, `.rv-bp-noncanon{fill:${C.basepair};stroke:none}`, `.rv-lw{stroke:${C.basepair};stroke-width:${C.basepairWidth};stroke-linejoin:round}`, `.rv-lw-cis{fill:${C.basepair}}`, `.rv-lw-trans{fill:${C.bg}}`, `.rv-lw-extra{stroke:${C.basepair};stroke-width:1.4;fill:none;stroke-dasharray:4 3;opacity:.8}`,  `.rv-pseudopair{stroke:${C.pseudopair};stroke-width:${C.pseudopairWidth};fill:none;stroke-linecap:round;stroke-dasharray:5 3}`, `.rv-base-circle{stroke:${C.baseStroke};stroke-width:${C.baseStrokeWidth};fill:${C.baseFill}}`, `.rv-base-label{font-family:${C.labelFont};font-size:${labelFSz};font-weight:bold;fill:${labelColor};text-anchor:middle}`, `.rv-base-index{font-family:${C.indexFont};font-size:${indexFSz};font-weight:bold;fill:${indexColor};text-anchor:middle}`,
				`.rv-ss-cons-label{font-family:${C.indexFont};font-size:${_gvn('--rv-annot-label-font-size', 12) * 1.6};font-weight:bold;fill:${indexColor};paint-order:stroke fill}`,
				`.rv-ss-cons-line{stroke:${C.backbone};stroke-width:${C.backboneWidth};fill:none;stroke-linecap:round;stroke-linejoin:round}`,
				`.rv-ss-cons-leader{stroke:${C.backbone};stroke-width:${C.backboneWidth};fill:none;stroke-linecap:round}`,
			].join('\n');
			exp.appendChild(st);
			// Scene clone, strip hit circles (mouse-only), shrink erasers, scale real circles
			const sc2 = this._scene.cloneNode(true);
			sc2.removeAttribute('transform');
			sc2.querySelectorAll('circle.rv-hit').forEach(c => c.remove());
			sc2.querySelectorAll('circle.rv-hinge').forEach(c => c.remove()); // editing aid only
			sc2.querySelectorAll('.rv-selected').forEach(g => g.classList.remove('rv-selected'));
			sc2.querySelectorAll('circle.rv-eraser').forEach(c => {
				const r = parseFloat(c.getAttribute('r')) || BASE_R;
				c.setAttribute('r', r * 0.75); // About 1.1 times baseR
			});
			sc2.querySelectorAll('circle.rv-base-circle:not(.rv-eraser)').forEach(c => {
				const r = parseFloat(c.getAttribute('r')) || BASE_R;
				c.setAttribute('r', r * 1.1);
			});
			sc2.querySelectorAll('text').forEach(t => {
				t.setAttribute('dy', '0.3em');
			});
			// SS_cons labels: rebuild the inline style, no stroke halo,
			// font-size is scaled up (indexFSz = rawLSz * 1.6) for SVG resolution.
			// We also rescale the bg rects and re-anchor the label positions to match.
			const svgLScale = indexFSz / rawLSz; // = 1.6
			sc2.querySelectorAll('text.rv-ss-cons-label').forEach(t => {
				const anchor = t.getAttribute('text-anchor') || 'middle';
				// Shift the text anchor point to stay centred after font scale-up.
				// The extra half-height added by the larger font is (indexFSz - rawLSz) * 0.5
				// in the vertical direction, the horizontal position is already at the anchor edge.
				t.setAttribute('style',
					`font-size:${indexFSz};font-weight:bold;fill:${indexColor};` +
					`font-family:${C.indexFont};text-anchor:${anchor};dominant-baseline:middle`);
				t.removeAttribute('dy'); // dominant-baseline handles vertical centering
			});
			// SS_cons bg rects: recompute size from scratch using SVG font metrics.
			// Paired with text elements by index (same two-pass emission order).
			// Uses 0.6em char advance (Courier New monospace), tight bgPad for SVG scale.
			{
				const rects = Array.from(sc2.querySelectorAll('rect.rv-ss-cons-bg'));
				const txts = Array.from(sc2.querySelectorAll('text.rv-ss-cons-label'));
				const svgBgPad = indexFSz * 0.25; // Tighter padding at SVG scale
				const svgTh = indexFSz * 0.75; // Cap-height approximation
				const svgNh = svgTh + svgBgPad * 2; // Total rect height
				rects.forEach((r, i) => {
					const t = txts[i];
					if (!t) return;
					const label = t.textContent || '';
					const svgTw = label.length * indexFSz * 0.6; // True monospace advance
					const svgNw = svgTw + svgBgPad * 2;
					// ly = vertical centre, recovered from the old rect
					const oldY = parseFloat(r.getAttribute('y')) || 0;
					const oldH = parseFloat(r.getAttribute('height')) || 0;
					const ly = oldY + oldH / 2;
					// lx and anchor from the paired text element
					const lx = parseFloat(t.getAttribute('x')) || 0;
					const anchor = t.getAttribute('text-anchor') || 'middle';
					let nx;
					if (anchor === 'end') nx = lx - svgNw;
					else if (anchor === 'start') nx = lx;
					else nx = lx - svgNw / 2;
					r.setAttribute('x', nx);
					r.setAttribute('y', ly - svgNh / 2);
					r.setAttribute('width', svgNw);
					r.setAttribute('height', svgNh);
				});
			}
			// SS_cons lines: use class styling
			sc2.querySelectorAll('path.rv-ss-cons-line').forEach(p => {
				p.removeAttribute('style');
			});
			// SS_cons leader lines: use class styling + tiny gap at label end
			sc2.querySelectorAll('line.rv-ss-cons-leader').forEach(l => {
				const x1 = parseFloat(l.getAttribute('x1'));
				const y1 = parseFloat(l.getAttribute('y1'));
				const x2 = parseFloat(l.getAttribute('x2'));
				const y2 = parseFloat(l.getAttribute('y2'));
				const dist = Math.hypot(x2 - x1, y2 - y1);
				const gap = Math.min(rawLSz * 1.0, dist * 0.15);
				if (dist > gap) {
					const dx = (x2 - x1) / dist;
					const dy = (y2 - y1) / dist;
					l.setAttribute('x1', x1 + dx * gap);
					l.setAttribute('y1', y1 + dy * gap);
				}
				l.removeAttribute('style');
			});
			exp.appendChild(sc2);
			if (hasColorLegend) {
				const lx = vbX + vbW - clW - pad;
				const ly = vbY + (vbH - lgndH2) + LSEP;
				const ctype = colorMap.type || 'gradient';
				const cMin = ctype === 'discrete' ? (colorMap.min ?? 0) : clStops[0].value;
				const cMax = clMax;
				const cRange = cMax - cMin || 1;
				const cpct = v => (v - cMin) / cRange;
				// Shared defs element (gradient + clipPath both live here)
				const defs2 = document.createElementNS(NS, 'defs');
				exp.appendChild(defs2);
				const barY = ly + LY;
				// ClipPath, clips every fill rect to the rounded-corner outline shape
				const clipId = 'rv-bar-clip';
				const cp = document.createElementNS(NS, 'clipPath');
				cp.setAttribute('id', clipId);
				const cr = document.createElementNS(NS, 'rect');
				cr.setAttribute('x', lx);
				cr.setAttribute('y', barY);
				cr.setAttribute('width', clW);
				cr.setAttribute('height', clGradH);
				cr.setAttribute('rx', 2 * LS);
				cr.setAttribute('ry', 2 * LS);
				cp.appendChild(cr);
				defs2.appendChild(cp);
				if (ctype === 'discrete') {
					// Discrete, solid rects per band, clipped to rounded outline
					const g = document.createElementNS(NS, 'g');
					g.setAttribute('clip-path', `url(#${clipId})`);
					let fromVal = cMin;
					for (const s of clStops) {
						const x1 = lx + clW * cpct(fromVal);
						const bw = clW * cpct(s.value) - clW * cpct(fromVal);
						const band = document.createElementNS(NS, 'rect');
						band.setAttribute('x', x1);
						band.setAttribute('y', barY);
						band.setAttribute('width', bw);
						band.setAttribute('height', clGradH);
						band.setAttribute('fill', s.color);
						g.appendChild(band);
						fromVal = s.value;
					}
					exp.appendChild(g);
				} else {
					// Gradient, linearGradient (single rect already rounded)
					const grad = document.createElementNS(NS, 'linearGradient');
					grad.setAttribute('id', 'rv-exp-grad');
					grad.setAttribute('x1', '0%');
					grad.setAttribute('y1', '0%');
					grad.setAttribute('x2', '100%');
					grad.setAttribute('y2', '0%');
					clStops.forEach(s => {
						const stop = document.createElementNS(NS, 'stop');
						stop.setAttribute('offset', (cpct(s.value) * 100).toFixed(1) + '%');
						stop.setAttribute('stop-color', s.color);
						grad.appendChild(stop);
					});
					defs2.appendChild(grad);
					const bar = document.createElementNS(NS, 'rect');
					bar.setAttribute('x', lx);
					bar.setAttribute('y', barY);
					bar.setAttribute('width', clW);
					bar.setAttribute('height', clGradH);
					bar.setAttribute('rx', 2 * LS);
					bar.setAttribute('fill', 'url(#rv-exp-grad)');
					exp.appendChild(bar);
				}
				// Rounded outline drawn on top of fills
				const outline = document.createElementNS(NS, 'rect');
				outline.setAttribute('x', lx);
				outline.setAttribute('y', barY);
				outline.setAttribute('width', clW);
				outline.setAttribute('height', clGradH);
				outline.setAttribute('rx', 2 * LS);
				outline.setAttribute('fill', 'none');
				outline.setAttribute('stroke', C.muted);
				outline.setAttribute('stroke-width', 0.5 * LS);
				exp.appendChild(outline);
				// Labels
				const lblVals = ctype === 'discrete' ? [cMin, ...clStops.map(s => s.value)] : clStops.map(s => s.value);
				const allInt = lblVals.every(v => Number.isInteger(v));
				const fmt = v => allInt ? String(v) : parseFloat(v.toPrecision(3)).toString();
				const lblY = barY + clGradH + clLblH * 0.85;
				lblVals.forEach((v, idx, arr) => {
					const t = document.createElementNS(NS, 'text');
					t.setAttribute('y', lblY);
					t.setAttribute('font-family', 'monospace');
					t.setAttribute('font-size', LFONT_SM);
					t.setAttribute('fill', C.muted);
					t.setAttribute('text-anchor', 'middle');
					// Center all labels on their boundary, first at bar left, last at bar right
					const xPos = idx === 0 ? lx : idx === arr.length - 1 ? lx + clW : lx + clW * cpct(v);
					t.setAttribute('x', xPos);
					t.textContent = fmt(v);
					exp.appendChild(t);
				});
				// NaN swatch below labels
				if (colorMap.nanColor) {
					const nanY = lblY + clLblH * 0.5;
					const sw = document.createElementNS(NS, 'rect');
					sw.setAttribute('x', lx);
					sw.setAttribute('y', nanY);
					sw.setAttribute('width', LSWH);
					sw.setAttribute('height', LSWH);
					sw.setAttribute('rx', 2 * LS);
					sw.setAttribute('fill', colorMap.nanColor);
					exp.appendChild(sw);
					const nt = document.createElementNS(NS, 'text');
					nt.setAttribute('x', lx + LSWH + LX * 0.6);
					nt.setAttribute('y', nanY + LSWH * 0.82);
					nt.setAttribute('font-family', 'monospace');
					nt.setAttribute('font-size', LFONT_SM);
					nt.setAttribute('fill', C.muted);
					nt.textContent = 'NaN';
					exp.appendChild(nt);
				}
			}
			// Pair-annotation legend
			if (hasPAnnotLegend) {
				const lx = vbX + pad + (hasAlnLegend ? alW + 2 * LX : 0);
				const ly = vbY + (vbH - lgndH2) + LSEP;
				const paOpa = parseFloat(_gv('--rv-pair-annot-opacity')) || 0.5;
				const paStroke = parseFloat(_gv('--rv-pair-annot-stroke-width')) || 1.5;
				let paRow = 0;
				paEntries.forEach(({
					key,
					color,
					isHelix,
					solid,
					gradient,
					from,
					to,
					rows = 1
				}) => {
					const ey = ly + LY + paRow * LROW;
					paRow += rows;
					if (gradient) {
						// Continuous scale: one bar with its two end labels underneath
						const gw = LSWW * 5;
						const grad = document.createElementNS(NS, 'linearGradient');
						grad.setAttribute('id', 'rv-exp-prob-grad');
						grad.setAttribute('x1', '0%');
						grad.setAttribute('y1', '0%');
						grad.setAttribute('x2', '100%');
						grad.setAttribute('y2', '0%');
						gradient.forEach(g => {
							const stop = document.createElementNS(NS, 'stop');
							stop.setAttribute('offset', g.offset.toFixed(1) + '%');
							stop.setAttribute('stop-color', g.color);
							grad.appendChild(stop);
						});
						const probDefs = document.createElementNS(NS, 'defs');
						probDefs.appendChild(grad);
						exp.appendChild(probDefs);
						const bar = document.createElementNS(NS, 'rect');
						bar.setAttribute('x', lx);
						bar.setAttribute('y', ey);
						bar.setAttribute('width', gw);
						bar.setAttribute('height', LSWH);
						bar.setAttribute('rx', 2 * LS);
						bar.setAttribute('fill', 'url(#rv-exp-prob-grad)');
						exp.appendChild(bar);
						[[from, lx, 'start'], [to, lx + gw, 'end']].forEach(([label, x, anchor]) => {
							const t = document.createElementNS(NS, 'text');
							t.setAttribute('x', x);
							t.setAttribute('y', ey + LSWH + LFONT_SM * 1.2);
							t.setAttribute('text-anchor', anchor);
							t.setAttribute('font-family', 'monospace');
							t.setAttribute('font-size', LFONT_SM);
							t.setAttribute('fill', C.muted);
							t.textContent = label;
							exp.appendChild(t);
						});
						return;
					}
					const sw = document.createElementNS(NS, 'rect');
					sw.setAttribute('x', lx);
					sw.setAttribute('y', ey);
					sw.setAttribute('width', LSWW);
					sw.setAttribute('height', LSWH);
					sw.setAttribute('rx', 2 * LS);
					sw.setAttribute('fill', color);
					sw.setAttribute('fill-opacity', solid ? 1 : isHelix ? 0.35 : paOpa);
					sw.setAttribute('stroke', color);
					sw.setAttribute('stroke-width', paStroke * LS * 0.5);
					sw.setAttribute('stroke-opacity', isHelix ? 0.8 : Math.min(1, paOpa * 2.5));
					exp.appendChild(sw);
					const kt = document.createElementNS(NS, 'text');
					kt.setAttribute('x', lx + LSWW + LX * 0.8);
					kt.setAttribute('y', ey + LSWH * 0.85);
					kt.setAttribute('font-family', 'monospace');
					kt.setAttribute('font-size', LFONT);
					kt.setAttribute('fill', C.baseText);
					kt.textContent = key;
					exp.appendChild(kt);
				});
			}
			// Stockholm alignment legend (nucleotide present + identity)
			if (hasAlnLegend) {
				const lx = vbX + pad;
				const ly = vbY + (vbH - lgndH2) + LSEP;
				const col2X = lx + alCol1W + 2 * LX;
				const rowY0 = ly + LY;
				ALN_CIRC.forEach(({
					fill,
					label
				}, idx) => {
					const cy = rowY0 + idx * LROW + alCR;
					const circ = document.createElementNS(NS, 'circle');
					circ.setAttribute('cx', lx + alCR);
					circ.setAttribute('cy', cy);
					circ.setAttribute('r', alCR);
					circ.setAttribute('fill', fill);
					circ.setAttribute('stroke', C.baseStroke);
					circ.setAttribute('stroke-width', Math.max(0.5, LS * 0.8));
					exp.appendChild(circ);
					const lt = document.createElementNS(NS, 'text');
					lt.setAttribute('x', lx + alCR * 2 + LX);
					lt.setAttribute('y', cy + LFONT * 0.4);
					lt.setAttribute('font-family', 'monospace');
					lt.setAttribute('font-size', LFONT);
					lt.setAttribute('fill', C.baseText);
					lt.textContent = label;
					exp.appendChild(lt);
				});
				ALN_LETT.forEach(({
					color,
					label
				}, idx) => {
					const cy = rowY0 + idx * LROW + alCR;
					const letter = document.createElementNS(NS, 'text');
					letter.setAttribute('x', col2X);
					letter.setAttribute('y', cy + LFONT * 0.4);
					letter.setAttribute('font-family', 'monospace');
					letter.setAttribute('font-size', LFONT * 1.4);
					letter.setAttribute('font-weight', 'bold');
					letter.setAttribute('fill', color);
					letter.textContent = 'N';
					exp.appendChild(letter);
					const ll = document.createElementNS(NS, 'text');
					ll.setAttribute('x', col2X + LFONT * 1.4 + LX);
					ll.setAttribute('y', cy + LFONT * 0.4);
					ll.setAttribute('font-family', 'monospace');
					ll.setAttribute('font-size', LFONT);
					ll.setAttribute('fill', C.baseText);
					ll.textContent = label;
					exp.appendChild(ll);
				});
				// Base-pair type rows (under circles column)
				const bpRow0Y = rowY0 + ALN_CIRC.length * LROW + LROW * 0.6;
				const bpNW = LFONT * 1.4;
				const bpBond = LFONT * 0.8;
				// Place the two Ns at fixed centres so the bond sits exactly between them
				const bpNcL = lx + alCR; // Centre-x of left N (aligns with circle column)
				const bpNcR = bpNcL + bpNW + bpBond; // Centre-x of right N
				[{
						bond: 'wc',
						label: 'Canonical'
					},
					{
						bond: 'nc',
						label: 'Non-canonical'
					},
				].forEach(({
					bond,
					label
				}, idx) => {
					const ry = bpRow0Y + idx * LROW + alCR;
					// Left N, matches the inset base letter pattern: y=ry, dy=0.35em
					const nL = document.createElementNS(NS, 'text');
					nL.setAttribute('x', bpNcL);
					nL.setAttribute('y', ry);
					nL.setAttribute('dy', '0.3em');
					nL.setAttribute('text-anchor', 'middle');
					nL.setAttribute('font-family', 'monospace');
					nL.setAttribute('font-size', LFONT * 1.4);
					nL.setAttribute('font-weight', 'bold');
					nL.setAttribute('fill', '#111111');
					nL.textContent = 'N';
					exp.appendChild(nL);
					// Bond at ry (same as inset bonds)
					const bx1 = bpNcL + bpNW * 0.5 + LX * 0.2;
					const bx2 = bpNcR - bpNW * 0.5 - LX * 0.2;
					if (bond === 'wc') {
						const ln = document.createElementNS(NS, 'line');
						ln.setAttribute('x1', bx1);
						ln.setAttribute('y1', ry);
						ln.setAttribute('x2', bx2);
						ln.setAttribute('y2', ry);
						ln.setAttribute('stroke', C.basepair || '#1f2328');
						ln.setAttribute('stroke-width', Math.max(0.5, LS * 1.2));
						exp.appendChild(ln);
					} else {
						const dot = document.createElementNS(NS, 'circle');
						dot.setAttribute('cx', (bx1 + bx2) * 0.5);
						dot.setAttribute('cy', ry);
						dot.setAttribute('r', Math.max(0.8, LS * 1.5));
						dot.setAttribute('fill', C.basepair || '#1f2328');
						exp.appendChild(dot);
					}
					// Right N
					const nR = document.createElementNS(NS, 'text');
					nR.setAttribute('x', bpNcR);
					nR.setAttribute('y', ry);
					nR.setAttribute('dy', '0.3em');
					nR.setAttribute('text-anchor', 'middle');
					nR.setAttribute('font-family', 'monospace');
					nR.setAttribute('font-size', LFONT * 1.4);
					nR.setAttribute('font-weight', 'bold');
					nR.setAttribute('fill', '#111111');
					nR.textContent = 'N';
					exp.appendChild(nR);
					// Label
					const bpLbl = document.createElementNS(NS, 'text');
					bpLbl.setAttribute('x', bpNcR + bpNW * 0.5 + LX);
					bpLbl.setAttribute('y', ry);
					bpLbl.setAttribute('dy', '0.3em');
					bpLbl.setAttribute('font-family', 'monospace');
					bpLbl.setAttribute('font-size', LFONT);
					bpLbl.setAttribute('fill', C.baseText);
					bpLbl.textContent = label;
					exp.appendChild(bpLbl);
				});
				// % canonical pairs gradient (beside base-pair type column)
				if (this._covCanonMode && this._rna?.pairCanonPct) {
					const lo = this._covCanonLow || '#d73027';
					const mi = this._covCanonMid || '#fee090';
					const hi = this._covCanonHigh || '#1a9850';
					// x: right of the bp label column ("Non-canonical" ~ 13 chars at LFONT)
					const canonX = bpNcR + bpNW * 0.5 + LX + LFONT * 7.5 + LX * 4;
					const gradW = LROW * 5;
					const gradH = LSWH;
					const hdrY = rowY0 + ALN_LETT.length * LROW + LROW * 1.7;
					const barY = hdrY + LROW * 0.85;
					// Sub-header
					const canonHdr = document.createElementNS(NS, 'text');
					canonHdr.setAttribute('x', canonX + gradW * 0.5);
					canonHdr.setAttribute('y', hdrY);
					canonHdr.setAttribute('text-anchor', 'middle');
					canonHdr.setAttribute('dy', '0.35em');
					canonHdr.setAttribute('font-family', 'monospace');
					canonHdr.setAttribute('font-size', LFONT_SM);
					canonHdr.setAttribute('font-weight', 'bold');
					canonHdr.setAttribute('fill', C.muted);
					canonHdr.textContent = '% Canonical pairs';
					exp.appendChild(canonHdr);
					// Gradient def
					const defs = document.createElementNS(NS, 'defs');
					const grad = document.createElementNS(NS, 'linearGradient');
					const gradId = 'rv-canon-grad';
					grad.setAttribute('id', gradId);
					[{
						offset: '0%',
						color: lo
					}, {
						offset: '50%',
						color: mi
					}, {
						offset: '100%',
						color: hi
					}].forEach(({
						offset,
						color
					}) => {
						const stop = document.createElementNS(NS, 'stop');
						stop.setAttribute('offset', offset);
						stop.setAttribute('stop-color', color);
						grad.appendChild(stop);
					});
					defs.appendChild(grad);
					exp.appendChild(defs);
					const bar = document.createElementNS(NS, 'rect');
					bar.setAttribute('x', canonX);
					bar.setAttribute('y', barY);
					bar.setAttribute('width', gradW);
					bar.setAttribute('height', gradH);
					bar.setAttribute('rx', 2 * LS);
					bar.setAttribute('fill', `url(#${gradId})`);
					exp.appendChild(bar);
					// 0% / 50% / 100% labels
					[{
						pct: '0%',
						anchor: 'middle',
						x: canonX
					}, {
						pct: '50%',
						anchor: 'middle',
						x: canonX + gradW * 0.5
					}, {
						pct: '100%',
						anchor: 'middle',
						x: canonX + gradW
					}].forEach(({
						pct,
						anchor,
						x
					}) => {
						const lbl = document.createElementNS(NS, 'text');
						lbl.setAttribute('x', x);
						lbl.setAttribute('y', barY + gradH + LFONT * 1.1);
						lbl.setAttribute('text-anchor', anchor);
						lbl.setAttribute('font-family', 'monospace');
						lbl.setAttribute('font-size', LFONT_SM);
						lbl.setAttribute('fill', C.muted);
						lbl.textContent = pct;
						exp.appendChild(lbl);
					});
				}
			}
			// PK inset panels in SVG export
			// Mirrors _render() which handles both pseudoPairs and ssConsPkPairs
			const expIsStockholm = !!this._rna?.baseDisplay;
			if (expIsStockholm && (this._showR3dInsets !== false || this._showR3dLabels !== false)) {
				// One panel per distinct name (same names as on screen, same-named stems stacked in one panel)
				const expAllStems = this._insetGroups().map(({ label, stems }) => ({ featureName: label, stems }));

				if (expAllStems.length && this._showR3dInsets !== false) {
					// Stack the panels above everything drawn so far (labels, arcs and boxes can stick
					// out above the topmost base), not just above the base coordinates
					this._growExportViewBox(exp, pad / 2, maxPx);
					// Panel geometry (same proportions as interactive panels)
					const pk_baseR = BASE_R; // Previously scaled by Math.min(LS, 1.2) * 0.57 * 1.2
					const pk_colSep = pk_baseR * 6;
					const pk_rowStep = pk_baseR * 3.2;
					const pk_col5x = pk_baseR * 2;
					const pk_col3x = pk_col5x + pk_colSep;
					const _pkHelixPad = ((parseFloat(_gv('--rv-helix-annot-padding')) || BASE_R * 1.7) / BASE_R) * pk_baseR;
					const pk_vPad = Math.max(pk_baseR * 1.5, _pkHelixPad / 2 + pk_baseR * 0.5);
					const pk_hPad = pk_baseR * 2;
					const pk_gap = pk_baseR * 4;
					const pk_titleH = indexFSz * 1.8 + pk_baseR * 2.5;
					// Per-panel width: each panel sized to its own title
					const pk_titleCharW = indexFSz * 1.8 * 0.6; // Approx monospace char width
					const pk_stemW = pk_colSep + pk_baseR * 4; // Minimum width for stem diagram
					const pk_panelWidths = expAllStems.map(({ featureName: lbl }) =>
						Math.max(pk_stemW, (lbl?.length || 0) * pk_titleCharW + pk_baseR * 2)
					);
					const pk_totalW = pk_panelWidths.reduce((s, w) => s + w + pk_hPad, 0) - pk_hPad;
					// Panel height: sum of all stems in the group + gap between stems
					const pk_stemGap = pk_baseR * 5; // Gap between stacked stems in one panel
					const pk_maxH = Math.max(...expAllStems.map(({ stems }) => {
						const totalRows = stems.reduce((s, stem) => s + stem.length, 0);
						const stemGaps = (stems.length - 1) * pk_stemGap;
						return (totalRows - 1) * pk_rowStep + pk_baseR * 2 + pk_vPad + pk_vPad * 0.4 + stemGaps;
					})) + pk_titleH + pk_vPad;

					const pk_blockH = pk_maxH + pk_gap;
					let oldVbY, oldVbH;
					[vbX, oldVbY, vbW, oldVbH] = exp.getAttribute('viewBox').split(' ').map(Number);
					const newVbY = oldVbY - pk_blockH;
					// Extend width if panels are wider than the structure
					const pk_panelsTotalW = pk_totalW + 2 * pad;
					if (pk_panelsTotalW > vbW) {
						const extra = pk_panelsTotalW - vbW;
						vbX = vbX - extra / 2;
						vbW = pk_panelsTotalW;
						exp.setAttribute('viewBox', `${vbX} ${newVbY} ${vbW} ${oldVbH + pk_blockH}`);
						exp.setAttribute('width', Math.round(vbW * scale));
					} else {
						exp.setAttribute('viewBox', `${vbX} ${newVbY} ${vbW} ${oldVbH + pk_blockH}`);
					}
					exp.setAttribute('height', Math.round((oldVbH + pk_blockH) * scale));

					const pk_startX = vbX + (vbW - pk_totalW) / 2;
					const pk_startY = newVbY + pk_gap * 0.4;

					const _scale2 = pk_baseR / BASE_R;
					const dotR2 = _gvn('--rv-noncanon-dot-r', 4.5) * _scale2;
					const helixColor2 = _gv('--rv-helix-annot-color') || '#aff0a8';
					const helixOpa2 = parseFloat(_gv('--rv-helix-annot-opacity')) || 0.5;
					const pAnnotOpa2 = parseFloat(_gv('--rv-pair-annot-opacity')) || 0.5;
					const pAnnotSW2 = (parseFloat(_gv('--rv-pair-annot-stroke-width')) || 1.5) * _scale2;
					const pAnnotPad2 = (parseFloat(_gv('--rv-pair-annot-padding')) || 16) * _scale2;
					const bsW2 = _gvn('--rv-base-stroke-width', 2) * _scale2;
					const bgCol2 = C.bg;

					expAllStems.forEach(({ stems, featureName: lbl }, si) => {
						const pk_svgW = pk_panelWidths[si];
						// panelX: sum of previous panel widths + hPad gaps
						const panelX = pk_startX + pk_panelWidths.slice(0, si).reduce((s, w) => s + w + pk_hPad, 0);
						// Center stem columns within this panel's width
						const stemContentW = pk_colSep + pk_baseR * 4;
						const stemOffsetX = (pk_svgW - stemContentW) / 2;
						const pk_col5x_l = stemOffsetX + pk_baseR * 2;
						const pk_col3x_l = pk_col5x_l + pk_colSep;
						const panelG = document.createElementNS(NS, 'g');
						exp.appendChild(panelG);
						// Layers as in the on-screen panels, from bottom to top:
						// backbone, erasers, helix boxes, pair / covariation / canon boxes, bases, bonds
						const [L_bb, L_era, L_hbox, L_abox, L_base, L_bp] = Array.from({ length: 6 }, () => document.createElementNS(NS, 'g'));

						// Build inCoords and inPairs2 across all stems in this panel
						const inCoords = {}, inPairs2 = {};
						let _rowY = pk_startY + pk_titleH + pk_vPad;
						stems.forEach(stem => {
							stem.forEach((ps, k) => {
								if (ps.i >= 0) inCoords[ps.i] = { x: panelX + pk_col5x_l, y: _rowY + k * pk_rowStep };
								if (ps.j >= 0) inCoords[ps.j] = { x: panelX + pk_col3x_l, y: _rowY + k * pk_rowStep };
								if (ps.i >= 0 && ps.j >= 0) { inPairs2[ps.i] = ps.j; inPairs2[ps.j] = ps.i; }
							});
							_rowY += (stem.length - 1) * pk_rowStep + pk_baseR * 2 + pk_stemGap;
						});

						// Panel total height
						const totalRows = stems.reduce((s, stem) => s + stem.length, 0);
						const stemGapsTotal = (stems.length - 1) * pk_stemGap;
						const panelH = (totalRows - 1) * pk_rowStep + pk_baseR * 2 + pk_vPad + pk_vPad * 0.4 + stemGapsTotal;
						const row0y = pk_startY + pk_titleH + pk_vPad;

						// Background
						const bgRect = document.createElementNS(NS, 'rect');
						bgRect.setAttribute('x', panelX - pk_baseR * 0.5);
						bgRect.setAttribute('y', pk_startY);
						bgRect.setAttribute('width', pk_svgW + pk_baseR);
						bgRect.setAttribute('height', pk_titleH + pk_vPad + panelH + pk_vPad * 0.4);
						bgRect.setAttribute('rx', pk_baseR * 0.6);
						bgRect.setAttribute('fill', bgCol2); bgRect.setAttribute('stroke', 'none');
						panelG.appendChild(bgRect);

						// Title
						const titleT = document.createElementNS(NS, 'text');
						titleT.setAttribute('x', panelX + pk_svgW * 0.5);
						titleT.setAttribute('y', pk_startY + pk_titleH * 0.65);
						titleT.setAttribute('text-anchor', 'middle');
						titleT.setAttribute('font-family', C.indexFont);
						titleT.setAttribute('font-size', indexFSz * 1.8);
						titleT.setAttribute('font-weight', '700');
						titleT.setAttribute('fill', C.muted);
						titleT.textContent = lbl.toUpperCase();
						panelG.appendChild(titleT);
						panelG.append(L_bb, L_era, L_hbox, L_abox, L_base, L_bp);

						// Per-stem rendering: backbone, erasers, helix box, bases, bonds
						let stemY = row0y;
						stems.forEach(stem => {
							const nbp = stem.length;

							// 1. Backbone
							if (nbp > 1) {
								[panelX + pk_col5x_l, panelX + pk_col3x_l].forEach(cx => {
									const l = document.createElementNS(NS, 'line');
									l.setAttribute('class', 'rv-backbone');
									l.setAttribute('x1', cx); l.setAttribute('y1', stemY);
									l.setAttribute('x2', cx); l.setAttribute('y2', stemY + (nbp - 1) * pk_rowStep);
									L_bb.appendChild(l);
								});
							}

							// 2. Eraser circles
							stem.forEach((ps, k) => {
								const ry = stemY + k * pk_rowStep;
								[[ps.i, panelX + pk_col5x_l], [ps.j, panelX + pk_col3x_l]].forEach(([ri, cx]) => {
									const bd = this._rna.baseDisplay?.[ri];
									if (!bd || bd.skip || bd.letter == null) return;
									const er = document.createElementNS(NS, 'circle');
									er.setAttribute('cx', cx); er.setAttribute('cy', ry);
									er.setAttribute('r', pk_baseR * 1.5);
									er.style.cssText = `fill:${bgCol2};stroke:none`;
									L_era.appendChild(er);
								});
							});

							// 3. Helix annotation box
							if (this._showPairAnnotations && !this._covCanonMode && this._rna.helixAnnotations?.length) {
								for (const ann of this._rna.helixAnnotations) {
									const hasPair =
										(ann.subHelices || []).some(sh =>
											sh.pos5p.some(ri => stem.some(p => p.i === ri || p.j === ri)) ||
											sh.pos3p.some(ri => stem.some(p => p.i === ri || p.j === ri))) ||
										(ann.pkPairs || []).some(pk => stem.some(p =>
											(p.i === pk.i && p.j === pk.j) || (p.i === pk.j && p.j === pk.i)));
									if (!hasPair) continue;
									const annPad2 = ann.padding ?? _pkHelixPad;
									const cx5 = panelX + pk_col5x_l, cx3 = panelX + pk_col3x_l;
									const yTop = stemY - annPad2, yBot = stemY + (nbp - 1) * pk_rowStep + annPad2;
									const bw2 = (cx3 - cx5) + annPad2 * 2, bh2 = yBot - yTop;
									const rx2 = Math.min(pk_baseR * 0.6, bw2 / 2, bh2 / 2);
									const r = document.createElementNS(NS, 'rect');
									r.setAttribute('x', cx5 - annPad2); r.setAttribute('y', yTop);
									r.setAttribute('width', bw2); r.setAttribute('height', bh2);
									r.setAttribute('rx', rx2); r.setAttribute('ry', rx2);
									r.setAttribute('fill', ann.color ?? helixColor2);
									r.setAttribute('fill-opacity', String(ann.opacity ?? helixOpa2));
									r.setAttribute('stroke', ann.color ?? helixColor2);
									r.setAttribute('stroke-opacity', '0.45');
									r.setAttribute('stroke-width', String(ann.strokeWidth ?? 1.5));
									L_hbox.appendChild(r);
									break;
								}
							}

							// 5. Base letters / fill circles
							stem.forEach((ps, k) => {
								const ry = stemY + k * pk_rowStep;
								[[ps.i, panelX + pk_col5x_l], [ps.j, panelX + pk_col3x_l]].forEach(([ri, cx]) => {
									const bd = this._rna.baseDisplay?.[ri];
									if (!bd || bd.skip) return;
									if (bd.letter !== null && bd.letter !== undefined) {
										const t = document.createElementNS(NS, 'text');
										t.setAttribute('x', cx); t.setAttribute('y', ry);
										t.setAttribute('dy', '0.35em'); t.setAttribute('text-anchor', 'middle');
										t.setAttribute('font-size', pk_baseR * 3);
										t.setAttribute('font-family', C.labelFont);
										t.setAttribute('font-weight', 'bold');
										t.setAttribute('fill', bd.textColor || C.baseText);
										t.textContent = bd.letter;
										L_base.appendChild(t);
									} else if (bd.fillColor) {
										const circ = document.createElementNS(NS, 'circle');
										circ.setAttribute('cx', cx); circ.setAttribute('cy', ry);
										circ.setAttribute('r', pk_baseR);
										circ.style.cssText = `fill:${bd.fillColor};stroke:${bd.strokeColor || '#111111'};stroke-width:${bsW2}`;
										L_base.appendChild(circ);
									}
								});
							});

							// 6. Bonds
							stem.forEach((ps, k) => {
								if (ps.i < 0 || ps.j < 0) return; // Bulged base, no bond
								const ry = stemY + k * pk_rowStep;
								const cx5 = panelX + pk_col5x_l, cx3 = panelX + pk_col3x_l;
								const b5 = (this._rna.sequence?.[ps.i] || '?').toUpperCase();
								const b3 = (this._rna.sequence?.[ps.j] || '?').toUpperCase();
								const canonPct = this._rna.pairCanonPct?.[ps.i] ?? null;
								this._mkStockholmBond(cx5, ry, cx3, ry, b5, b3, pk_baseR, dotR2, canonPct)
									.forEach(el => L_bp.appendChild(el));
							});

							stemY += (stem.length - 1) * pk_rowStep + pk_baseR * 2 + pk_stemGap;
						}); // End stems.forEach

						// 4. Pair annotation / covariation / % canonical boxes (across all stems)
						for (const b of this._insetAnnotBoxes(stems.flat(), inPairs2)) {
							const ic5 = inCoords[b.i], ic3 = inCoords[b.j];
							if (!ic5 || !ic3) continue;
							L_abox.appendChild(this._mkPairAnnotRect(ic5.x, ic5.y, ic3.x, ic3.y,
								b.color, b.opacity ?? pAnnotOpa2, b.strokeWidth ?? pAnnotSW2, b.padding ?? pAnnotPad2, pk_baseR));
						}
					}); // End expAllStems.forEach
				} // End if expAllStems.length
			}
			// Final safety growth (the inset panels and legends are placed inside the viewBox already)
			this._growExportViewBox(exp, pad / 2, maxPx);
			const exportId = this._id || this._structures?.[this._currentStructIdx]?.label || this._rna?._label || 'RF_structure';
			const exportName = exportId.replace(/[^a-zA-Z0-9_\-\.]/g, '_') + '.svg';
			const svgString = new XMLSerializer().serializeToString(exp);
			if (returnString) return svgString;
			const blob = new Blob([svgString], {
				type: 'image/svg+xml'
			});
			const a = document.createElement('a');
			a.href = URL.createObjectURL(blob);
			a.download = exportName;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			setTimeout(() => URL.revokeObjectURL(a.href), 1000);
		}
		// The drawing as a PNG blob, scale 1 being the SVG's own size
		async toPNG(scale = this._pngScale || 2) {
			const svgText = this._saveSVG(true);
			if (!svgText) return null;
			const m = svgText.match(/viewBox="\s*([-\d.]+)[ ,]+([-\d.]+)[ ,]+([\d.]+)[ ,]+([\d.]+)/);
			const w = m ? parseFloat(m[3]) : 1000,
				h = m ? parseFloat(m[4]) : 1000;
			// A data: URL, not a blob: one - the Electron shell's img-src policy allows data: only
			const url = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svgText);
			{
				const img = new Image();
				await new Promise((res, rej) => {
					img.onload = res;
					img.onerror = () => rej(new Error('Could not render the drawing to an image.'));
					img.src = url;
				});
				const cv = document.createElement('canvas');
				cv.width = Math.max(1, Math.round(w * scale));
				cv.height = Math.max(1, Math.round(h * scale));
				const ctx = cv.getContext('2d');
				ctx.fillStyle = this._gv('--rv-bg') || '#ffffff';
				ctx.fillRect(0, 0, cv.width, cv.height);
				ctx.drawImage(img, 0, 0, cv.width, cv.height);
				return await new Promise(res => cv.toBlob(res, 'image/png'));
			}
		}
		savePNG(scale) {
			return this.toPNG(scale).then(blob => {
				if (!blob) return;
				const id = this._id || this._structures?.[this._currentStructIdx]?.label || 'RFview_structure';
				const a = document.createElement('a');
				a.href = URL.createObjectURL(blob);
				a.download = id.replace(/[^a-zA-Z0-9_\-\.]/g, '_') + '.png';
				document.body.appendChild(a);
				a.click();
				document.body.removeChild(a);
				setTimeout(() => URL.revokeObjectURL(a.href), 1000);
			}).catch(e => this._showErrorDialog?.(e.message));
		}
		// Return the current structure as a standalone SVG string (no download)
		// Grow an export SVG's viewBox to the real bounds of its content: index labels, pseudoknot
		// arcs, annotation boxes and SS_cons labels (including dragged ones, via their transforms) can
		// all extend beyond the base centres the initial viewBox is built from. getBBox needs the SVG
		// in the document and a layout engine, so without one (jsdom) the bounds are estimated from
		// the element attributes instead.
		_growExportViewBox(exp, margin, maxPx) {
			let bb = null;
			if (typeof exp.getBBox === 'function') {
				const host = document.createElement('div');
				host.style.cssText = 'position:absolute;left:-100000px;top:0;visibility:hidden';
				host.appendChild(exp);
				document.body.appendChild(host);
				try { bb = exp.getBBox(); } catch (_) { bb = null; }
				host.remove();
			}
			if (!bb || !(bb.width > 0) || !(bb.height > 0)) bb = this._svgContentBounds(exp);
			if (!bb) return;
			const [cvX, cvY, cvW, cvH] = exp.getAttribute('viewBox').split(' ').map(Number);
			const newX = Math.min(cvX, bb.x - margin);
			const newY = Math.min(cvY, bb.y - margin);
			const newW = Math.max(cvX + cvW, bb.x + bb.width + margin) - newX;
			const newH = Math.max(cvY + cvH, bb.y + bb.height + margin) - newY;
			if (newX < cvX || newY < cvY || newW > cvW || newH > cvH) {
				exp.setAttribute('viewBox', `${newX} ${newY} ${newW} ${newH}`);
				const newScale = Math.min(1, maxPx / Math.max(newW, newH));
				exp.setAttribute('width', Math.round(newW * newScale));
				exp.setAttribute('height', Math.round(newH * newScale));
			}
		}
		// Bounding box of the drawable elements under `root`, estimated from their attributes (rect,
		// circle, ellipse, line, polyline, polygon, path and text) and honouring translate()
		// transforms on the way down. Returns {x, y, width, height}, or null when nothing is drawn.
		_svgContentBounds(root) {
			let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			const add = (x0, y0, x1, y1) => {
				if (![x0, y0, x1, y1].every(Number.isFinite)) return;
				minX = Math.min(minX, x0); minY = Math.min(minY, y0);
				maxX = Math.max(maxX, x1); maxY = Math.max(maxY, y1);
			};
			const num = (el, a, d = 0) => { const v = parseFloat(el.getAttribute(a)); return Number.isFinite(v) ? v : d; };
			const styleOf = (el, prop) => {
				const st = el.getAttribute('style') || '';
				const m = st.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`));
				return m ? m[1].trim() : el.getAttribute(prop);
			};
			const walk = (el, tx, ty) => {
				const tr = el.getAttribute('transform');
				if (tr) {
					const m = tr.match(/translate\(\s*([-+\d.eE]+)[\s,]*([-+\d.eE]*)\s*\)/);
					if (m) { tx += parseFloat(m[1]) || 0; ty += parseFloat(m[2]) || 0; }
				}
				const tag = el.localName;
				if (tag === 'rect') {
					const x = num(el, 'x') + tx, y = num(el, 'y') + ty;
					add(x, y, x + num(el, 'width'), y + num(el, 'height'));
				} else if (tag === 'circle') {
					const cx = num(el, 'cx') + tx, cy = num(el, 'cy') + ty, r = num(el, 'r');
					add(cx - r, cy - r, cx + r, cy + r);
				} else if (tag === 'ellipse') {
					const cx = num(el, 'cx') + tx, cy = num(el, 'cy') + ty, rx = num(el, 'rx'), ry = num(el, 'ry');
					add(cx - rx, cy - ry, cx + rx, cy + ry);
				} else if (tag === 'line') {
					add(Math.min(num(el, 'x1'), num(el, 'x2')) + tx, Math.min(num(el, 'y1'), num(el, 'y2')) + ty,
						Math.max(num(el, 'x1'), num(el, 'x2')) + tx, Math.max(num(el, 'y1'), num(el, 'y2')) + ty);
				} else if (tag === 'polyline' || tag === 'polygon') {
					const v = (el.getAttribute('points') || '').match(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g);
					if (v) for (let i = 0; i + 1 < v.length; i += 2) add(+v[i] + tx, +v[i + 1] + ty, +v[i] + tx, +v[i + 1] + ty);
				} else if (tag === 'path') {
					const b = this._pathBounds(el.getAttribute('d') || '');
					if (b) add(b[0] + tx, b[1] + ty, b[2] + tx, b[3] + ty);
				} else if (tag === 'text') {
					const fs = parseFloat(styleOf(el, 'font-size')) || 12;
					const w = (el.textContent || '').length * fs * 0.6;
					const anchor = styleOf(el, 'text-anchor') || 'start';
					const base = styleOf(el, 'dominant-baseline') || 'auto';
					const x = num(el, 'x') + tx, y = num(el, 'y') + ty;
					const x0 = anchor === 'middle' ? x - w / 2 : anchor === 'end' ? x - w : x;
					const y0 = (base === 'middle' || base === 'central') ? y - fs / 2 : y - fs * 0.8;
					add(x0, y0, x0 + w, y0 + fs);
				}
				for (const c of el.children) walk(c, tx, ty);
			};
			walk(root, 0, 0);
			return Number.isFinite(minX) ? { x: minX, y: minY, width: maxX - minX, height: maxY - minY } : null;
		}
		// Bounds [minX, minY, maxX, maxY] of a path's points (control points enclose the curves),
		// following absolute and relative commands. Returns null for an empty path.
		_pathBounds(d) {
			let x = 0, y = 0, sx = 0, sy = 0, minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			const pt = (px, py) => { minX = Math.min(minX, px); minY = Math.min(minY, py); maxX = Math.max(maxX, px); maxY = Math.max(maxY, py); };
			const re = /([MmLlHhVvCcSsQqTtAaZz])|([-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)/g;
			const argc = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, A: 7, Z: 0 };
			let cmd = 'M', buf = [], m;
			const flush = () => {
				const C = cmd.toUpperCase(), rel = cmd !== C, n = argc[C];
				if (C === 'Z') { x = sx; y = sy; buf = []; return; }
				for (let i = 0; n && i + n <= buf.length; i += n) {
					const a = buf.slice(i, i + n);
					if (C === 'H') { x = rel ? x + a[0] : a[0]; pt(x, y); continue; }
					if (C === 'V') { y = rel ? y + a[0] : a[0]; pt(x, y); continue; }
					if (C === 'A') { x = rel ? x + a[5] : a[5]; y = rel ? y + a[6] : a[6]; pt(x, y); continue; }
					for (let k = 0; k + 1 < a.length; k += 2) pt(rel ? x + a[k] : a[k], rel ? y + a[k + 1] : a[k + 1]);
					x = rel ? x + a[n - 2] : a[n - 2]; y = rel ? y + a[n - 1] : a[n - 1];
					if (C === 'M') { sx = x; sy = y; cmd = rel ? 'l' : 'L'; }
				}
				buf = [];
			};
			while ((m = re.exec(d))) {
				if (m[1]) { flush(); cmd = m[1]; if (cmd === 'Z' || cmd === 'z') flush(); }
				else buf.push(parseFloat(m[2]));
			}
			flush();
			return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
		}
		exportSVGString() {
			return this._saveSVG(true);
		}
		// Tooltip
		_onBaseEnter(e, idx) {
			const {
				pairs,
				pseudoPairs,
				values,
				sequence,
				baseDisplay,
				positionLabels
			} = this._rna;
			const posLabel = positionLabels?.[idx] ?? (idx + 1);
			const bd = baseDisplay?.[idx];
			let html;
			if (bd?.colStats) {
				// Stockholm alignment: show column composition
				const s = bd.colStats;
				const partner = pairs[idx];
				html = `<b>${posLabel}`;
				if (partner !== -1) html += ` ↔ ${positionLabels?.[partner] ?? (partner + 1)}`;
				const ps = pseudoPairs.find(p => p.i === idx || p.j === idx);
				if (ps) {
					const pk = ps.i === idx ? ps.j : ps.i;
					html += ` ↔ ${positionLabels?.[pk] ?? (pk + 1)} (pk)`;
				}
				html += `</b><br>A ${s.A}%<br>C ${s.C}%<br/>G ${s.G}%<br>U ${s.U}%`;
				if (s.gap > 0) html += `<br>– ${s.gap}%`;
			} else {
				// Standard structure: show base identity and pair partner
				html = `<b>${sequence[idx]}${posLabel}</b>`;
				const partner = pairs[idx];
				if (partner !== -1) html += ` ↔ ${sequence[partner]}${positionLabels?.[partner] ?? (partner + 1)}`;
				const ps = pseudoPairs.find(p => p.i === idx || p.j === idx);
				if (ps) {
					const pk = ps.i === idx ? ps.j : ps.i;
					html += ` ↔ ${sequence[pk]}${positionLabels?.[pk] ?? (pk + 1)}`;
				}
				const lw = this._rna.lwPairs?.filter(q => q.i === idx || q.j === idx) || [];
				for (const q of lw) {
					const o = q.i === idx ? q.j : q.i;
					html += `<br>${escHtml(q.lw)} with ${sequence[o] || ''}${positionLabels?.[o] ?? (o + 1)}`;
				}
				if (values && values[idx] != null) html += `<br>Value: ${values[idx].toFixed(3)}`;
			}
			this._tooltip.innerHTML = html;
			this._tooltip.style.display = 'block';
			this._positionTooltip(e.clientX, e.clientY);
		}
		_positionTooltip(cx, cy) {
			const rect = this._canvas.getBoundingClientRect();
			this._tooltip.style.left = (cx - rect.left + 14) + 'px';
			this._tooltip.style.top = (cy - rect.top + 14) + 'px';
		}
		// CSS variable helpers
		_gv(prop) {
			return getComputedStyle(this._root).getPropertyValue(prop).trim();
		}
		_gvn(prop, def) {
			return parseFloat(this._gv(prop)) || def;
		}
		// Sync reactivity legend visibility with current state
		_updateLegendVisibility() {
			this._legend.style.display = (this._showColors && this._rna?.values) ? 'block' : 'none';
			requestAnimationFrame(() => this._scaleOverlays());
		}
		// Error display
		_showError(msg) {
			this._rna = null;
			this._scene.innerHTML = '';
			this._errEl.style.display = 'none';
			if (this._sbSeq) this._sbSeq.textContent = '-';
			if (this._sbPairs) this._sbPairs.textContent = '- pairs';
			if (this._errDialog && this._errDialogBody) {
				this._errDialogBody.textContent = msg;
				this._errDialog.classList.add('rv-visible');
			} else {
				this._errEl.innerHTML = `<span style="font-size:24px;">⚠</span>&nbsp; ${escHtml(msg)}`;
				this._errEl.style.display = 'block';
			}
		}
		_showErrorDialog(msg) {
			if (this._errDialog && this._errDialogBody) {
				this._errDialogBody.textContent = msg;
				this._errDialog.classList.add('rv-visible');
			}
		}
		// Interaction
		// Returns true when a helix has no enclosing base-pair, i.e. it lives
		// directly in the flat exterior loop (not nested inside another helix).
		_isExteriorLoop(helix) {
			const {
				pairs
			} = this._rna;
			const hi = helix.i;
			for (let k = 0; k < hi; k++) {
				if (pairs[k] > hi) return false; // A pair that encloses hi
			}
			return true;
		}
		// Signed distance (sign only) from point (mx,my) to the backbone axis
		// (the line through the two outermost bases of the helix).
		_getBackboneSide(helix, coords, mx, my) {
			const {
				i: hi,
				j: hj
			} = helix;
			const ax = coords[hi].x,
				ay = coords[hi].y;
			const dx = coords[hj].x - ax,
				dy = coords[hj].y - ay;
			const len = Math.hypot(dx, dy) || 1;
			// Unit normal to backbone
			const nx = -dy / len,
				ny = dx / len;
			return Math.sign((mx - ax) * nx + (my - ay) * ny);
		}
		// Reflect all bases strictly inside the helix (hi+1 to hj-1) across the
		// backbone axis (line through coords[hi] to coords[hj]).
		_flipInteriorAcrossBackbone(helix, coords) {
			const {
				i: hi,
				j: hj
			} = helix;
			const ax = coords[hi].x,
				ay = coords[hi].y;
			const dx = coords[hj].x - ax,
				dy = coords[hj].y - ay;
			const len = Math.hypot(dx, dy) || 1;
			const ux = dx / len,
				uy = dy / len; // Unit along backbone
			for (let k = hi + 1; k < hj; k++) {
				const px = coords[k].x - ax,
					py = coords[k].y - ay;
				const t = px * ux + py * uy; // Projection onto backbone
				const perpX = px - t * ux,
					perpY = py - t * uy; // Perpendicular component
				coords[k].x = ax + t * ux - perpX; // Negate perp = reflect
				coords[k].y = ay + t * uy - perpY;
			}
		}
		_nucFill(i) {
			if (!this._nucColorOn || this._rna?.baseDisplay?.[i]?.skip) return null;
			const b = (this._rna.baseDisplay?.[i]?.letter ?? this._rna.sequence[i] ?? '').toUpperCase();
			return this._nucColors[b === 'T' ? 'U' : b] || null;
		}
		_findDirectHelix(idx) {
			const {
				pairs,
				n,
				helices
			} = this._rna;
			const j = pairs[idx];
			if (j === -1) return null;
			let i = Math.min(idx, j),
				jj = Math.max(idx, j);
			while (i > 0 && jj < n - 1 && pairs[i - 1] === jj + 1) {
				i--;
				jj++;
			}
			return helices.find(h => h.i === i && h.j === jj) || null;
		}
		_onMouseDown(e) {
			if (this._isAnimating) return;
			// Outline mode: the round ends of a domain drag its bounds along the backbone
			const domEnd = e.button === 0 && this._outlineMode && this._rna ? e.target.closest('.rv-outline-handle') : null;
			if (domEnd) {
				e.preventDefault();
				this._mouseDownPt = null; // this is not a click that picks a base
				this._outlineDrag = {
					rg: this._outlineDomains(false)[parseInt(domEnd.getAttribute('data-dom'))]?.ranges[parseInt(domEnd.getAttribute('data-range'))],
					key: +domEnd.getAttribute('data-end') ? 'end' : 'start',
				};
				this._canvas.classList.add('grabbing');
				return;
			}
			const grp = e.target.closest('[data-idx]');
			const idx0 = grp ? parseInt(grp.getAttribute('data-idx')) : -1;
			const ctrl = e.ctrlKey || e.metaKey;
			// Selection overlay: rotate the selection around the pivot, or move the pivot itself
			// A rotation point can also be dragged on its own, without selecting anything
			const hingeEl = e.button === 0 && !e.altKey && this._rna ? e.target.closest('.rv-hinge') : null;
			if (hingeEl) {
				e.preventDefault();
				this._beginUndo();
				this._pivotDrag = { hinge: parseInt(hingeEl.getAttribute('data-link')), selPivot: false };
				this._canvas.classList.add('grabbing');
				return;
			}
			const handle = e.button === 0 && !e.altKey && this._rna && this._sel.size ? e.target.closest('.rv-sel-rot,.rv-sel-pivot,.rv-sel-straight,.rv-sel-move') : null;
			if (handle) {
				e.preventDefault();
				if (handle.classList.contains('rv-sel-straight')) {
					this._straightenSelection();
					return;
				}
				if (handle.classList.contains('rv-sel-move')) {
					this._startMove([...this._sel], e);
					return;
				}
				if (handle.classList.contains('rv-sel-pivot')) {
					this._beginUndo();
					this._pivotDrag = { hinge: this._selHinge, selPivot: true };
					this._canvas.classList.add('grabbing');
					return;
				}
				const pv = this._selPivot,
					pt = this._clientToScene(e.clientX, e.clientY);
				const idxs = [...this._sel].filter(i => i < this._rna.n),
					set = new Set(idxs);
				this._selRot = {
					idxs,
					px: pv.x,
					py: pv.y,
					startAngle: Math.atan2(pt.y - pv.y, pt.x - pv.x),
					snapCoords: idxs.map(i => ({ x: this._rna.coords[i].x, y: this._rna.coords[i].y })),
					lcs: this._rna.helices.filter(h => set.has(h.i) && set.has(h.j)).map(h => ({ lc: h.loopCenter, x: h.loopCenter.x, y: h.loopCenter.y })),
				};
				this._canvas.classList.add('rotating');
				return;
			}
			if (this._rna && e.button === 0 && e.altKey && !ctrl) {
				const pt = this._clientToScene(e.clientX, e.clientY);
				const link = this._nearestBackbone(pt.x, pt.y, this._gvn('--rv-base-radius', BASE_R) * 1.4);
				if (link >= 0) {
					e.preventDefault();
					this._toggleHinge(link);
					return;
				}
			}
			// Ctrl+click on a base adds it to / removes it from the selection, Ctrl+drag on a
			// selected base moves the selection, and Ctrl+drag elsewhere draws a selection box
			// (hold Alt to subtract the box from the selection instead of adding to it).
			if (this._rna && !this._alnActive && e.button === 0 && ctrl) {
				e.preventDefault();
				if (idx0 >= 0) {
					this._selClick = { idx: idx0, x: e.clientX, y: e.clientY };
					if (this._sel.has(idx0)) this._startMove([...this._sel], e);
				} else {
					this._boxStart = { x: e.clientX, y: e.clientY, sub: e.altKey };
					this._updateSelRect(e);
					this._selRect.style.display = 'block';
				}
				return;
			}
			// Right-drag or Shift+drag on a base: translate the selection (if the base is in it),
			// else the base (unpaired) or its whole helix subtree (paired), stretching the
			// backbone bonds that connect it.
			if (grp && this._rna && !this._alnActive && (e.button === 2 || (e.button === 0 && e.shiftKey))) {
				e.preventDefault();
				if (this._sel.has(idx0)) return this._startMove([...this._sel], e);
				const block = this._lockedBlockOf(idx0);
				if (block) return this._startMove(block, e);
				const helix0 = this._findDirectHelix(idx0);
				const [lo, hi] = helix0 ? [helix0.i, helix0.j] : [idx0, idx0];
				this._startMove(Array.from({ length: hi - lo + 1 }, (_, k) => lo + k), e);
				return;
			}
			if (e.button !== 0) return;
			if (this._sel.size) {
				this._sel.clear();
				this._render();
			}
			this._mouseDownPt = { x: e.clientX, y: e.clientY }; // A drag (pan) must not count as an outline click
			if (this._sel.size) {
				this._beginUndo(); // Ctrl+Z brings the selection back
				this._sel.clear();
				this._commitUndo();
				this._render();
			}
			if (grp) {
				const idx = parseInt(grp.getAttribute('data-idx'));
				const helix = this._findDirectHelix(idx);
				if (helix) {
					e.preventDefault();
					const snapCoords = this._rna.coords.map(c => ({
						...c
					}));
					if (this._isExteriorLoop(helix)) {
						// Exterior-loop helix, flip above/below the backbone
						// Record which side of the backbone the helix interior is on.
						const lc = helix.loopCenter;
						const innerSide = this._getBackboneSide(helix, snapCoords, lc.x, lc.y);
						this._beginUndo();
						this._flipState = {
							helix,
							snapCoords,
							innerSide,
							snapLCs: this._rna.helices.map(h => ({
								x: h.loopCenter.x,
								y: h.loopCenter.y
							})),
						};
						this._canvas.classList.add('rotating');
					} else {
						// Interior-loop helix, rotate around the loop centre
						// Interior-loop helix, rotate around the loop centre
						const pt = this._clientToScene(e.clientX, e.clientY);
						// For NAView the loopCenter centroid can sit geometrically between the
						// helix arms, use the midpoint of the flanking backbone positions instead.
						let cx = helix.loopCenter.x,
							cy = helix.loopCenter.y;
						let navPath = null;
						if (this._rna._algo === 'naview') {
							const _hi = helix.i,
								_hj = helix.j;
							const _c = this._rna.coords;
							const _mlX = helix.ml.x,
								_mlY = helix.ml.y;
							let _sx = 0,
								_sy = 0,
								_cnt = 0;
							for (let _k = _mlX; _k < _hi; _k++) {
								_sx += _c[_k].x;
								_sy += _c[_k].y;
								_cnt++;
							}
							for (let _k = _hj + 1; _k <= _mlY; _k++) {
								_sx += _c[_k].x;
								_sy += _c[_k].y;
								_cnt++;
							}
							if (_cnt > 0) {
								cx = _sx / _cnt;
								cy = _sy / _cnt;
							}
							const _nu = helix.nextUnpaired,
								_pu = helix.prevUnpaired;
							const _nuRev = [..._nu].reverse();
							const _n = this._rna.n;
							const _lf = Math.max(0, _nu.length > 0 ? _nu[_nu.length - 1] - 1 : _hi - 1);
							const _rf = Math.min(_n - 1, _pu.length > 0 ? _pu[_pu.length - 1] + 1 : _hj + 1);
							const _pp = [_lf, ..._nuRev, _hi, _hj, ..._pu, _rf];
							const _pc = _pp.map(i => ({
								x: _c[i].x,
								y: _c[i].y
							}));
							const _al = [0];
							for (let _k = 1; _k < _pc.length; _k++) _al.push(_al[_k - 1] + Math.hypot(_pc[_k].x - _pc[_k - 1].x, _pc[_k].y - _pc[_k - 1].y));
							navPath = {
								pc: _pc,
								al: _al,
								total: _al[_al.length - 1],
								shi: _al[1 + _nuRev.length],
								shj: _al[2 + _nuRev.length]
							};
						}
						const startAngle = Math.atan2(pt.y - cy, pt.x - cx);
						// Snapshot loop centers of all helices so child loop centers
						// can be kept in sync as the drag progresses (see _onMouseMove).
						const snapLCs = this._rna.helices.map(h => ({
							x: h.loopCenter.x,
							y: h.loopCenter.y
						}));
						this._beginUndo();
						this._rotState = {
							helix,
							cx,
							cy,
							startAngle,
							snapCoords,
							snapLCs,
							navPath
						};
						this._canvas.classList.add('rotating');
						const r = Math.hypot(this._rna.coords[helix.i].x - cx, this._rna.coords[helix.i].y - cy);
						this._rotCirc.setAttribute('cx', cx);
						this._rotCirc.setAttribute('cy', cy);
						this._rotCirc.setAttribute('r', r || 30);
						this._rotLine.setAttribute('x1', cx);
						this._rotLine.setAttribute('y1', cy);
						this._rotLine.setAttribute('x2', cx + (r || 30) * Math.cos(startAngle));
						this._rotLine.setAttribute('y2', cy + (r || 30) * Math.sin(startAngle));
						this._rotRing.style.display = 'block';
					}
					return;
				}
			}
			this._panStart = {
				x: e.clientX - this._vx,
				y: e.clientY - this._vy
			};
			this._canvas.classList.add('grabbing');
		}
		// Non-Stockholm pseudoknot pairs as dashed quadratic arcs, bent towards the emptier side
		// (coarse occupancy grid of the bases). Pairs are grouped into pseudoknots (stems that
		// continue across a bulge on one side count as one), each drawn in one colour, and every
		// arc of a pseudoknot bends the way most of its arcs prefer. Shared by _render and the
		// transition frames.
		_drawPkArcs(g_pk, coords, pseudoPairs, cs, structPairs = this._rna?.pairs) {
			const _showAnnot = this._showPairAnnotations;
			const pkCovMap = _showAnnot ?
				new Map((this._rna.pseudoCovAnnotations || []).map(({
					i,
					j,
					color
				}) => [pairKey(i, j), color])) :
				new Map();
			const pkHelixGlowSet = _showAnnot ?
				new Set((this._rna.pseudoHelixCovAnnotations || []).map(({
					i,
					j
				}) => pairKey(i, j))) :
				new Set();
			const _helixColor = cs.getPropertyValue('--rv-helix-annot-color').trim() || '#aff0a8';
			const pkColor = cs.getPropertyValue('--rv-pseudopair').trim() || '#1f2328';
			const pkWidth = parseFloat(cs.getPropertyValue('--rv-basepair-width')) || 2.2;

			// Group pseudoPairs into pseudoknots: stems of consecutive pairs, continued across a bulge
			// of up to _INSET_MAX_BULGE unpaired bases on one side (the bulge rows are left out here)
			const pkHelices = groupPkStems(pseudoPairs, structPairs, _INSET_MAX_BULGE)
				.map(stem => stem.filter(ps => !ps.bulge));

			// Palette of distinct colors for multiple helices
			const PK_PALETTE = ['#e05c3a', '#3a7fe0', '#2ab56e', '#b83ab5', '#e0a53a', '#3ab5b5', '#8c5ae0', '#b5a03a'];
			const helixColorMap = new Map();
			const helixOf = new Map(); // Pair key, index of its pseudoknot
			pkHelices.forEach((helix, hi) => {
				const col = pkHelices.length > 1 ? PK_PALETTE[hi % PK_PALETTE.length] : pkColor;
				helix.forEach(ps => {
					helixColorMap.set(pairKey(ps.i, ps.j), col);
					helixOf.set(pairKey(ps.i, ps.j), hi);
				});
			});

			// Build occupancy grid from all base coords to guide arc direction
			const GRID = 30;
			let minGX = Infinity,
				maxGX = -Infinity,
				minGY = Infinity,
				maxGY = -Infinity;
			for (let k = 0; k < coords.length; k++) {
				if (coords[k].x < minGX) minGX = coords[k].x;
				if (coords[k].x > maxGX) maxGX = coords[k].x;
				if (coords[k].y < minGY) minGY = coords[k].y;
				if (coords[k].y > maxGY) maxGY = coords[k].y;
			}
			// Uniform cell size based on smaller dimension to avoid aspect-ratio bias
			const _span = Math.max(maxGX - minGX, maxGY - minGY, 1);
			const cellSize = _span / GRID;
			const occupancy = new Uint8Array((GRID + 2) * (GRID + 2));
			const markCell = (gx, gy) => {
				if (gx >= 0 && gx <= GRID && gy >= 0 && gy <= GRID)
					occupancy[gy * (GRID + 2) + gx] = 1;
			};
			for (let k = 0; k < coords.length; k++) {
				const gx = Math.min(GRID, Math.floor((coords[k].x - minGX) / cellSize));
				const gy = Math.min(GRID, Math.floor((coords[k].y - minGY) / cellSize));
				// Mark the cell and its immediate neighbours for a soft radius
				for (let dy = -1; dy <= 1; dy++)
					for (let dx = -1; dx <= 1; dx++)
						markCell(gx + dx, gy + dy);
			}
			const sampleOcc = (px, py) => {
				if (px < minGX || px > maxGX || py < minGY || py > maxGY) return 0;
				const gx = Math.min(GRID, Math.max(0, Math.floor((px - minGX) / cellSize)));
				const gy = Math.min(GRID, Math.max(0, Math.floor((py - minGY) / cellSize)));
				return occupancy[gy * (GRID + 2) + gx];
			};
			const arcOcc = (ax, ay, cpx, cpy, bx, by) => {
				let sum = 0;
				for (let s = 1; s < 8; s++) {
					const t = s / 8;
					const px = (1 - t) * (1 - t) * ax + 2 * (1 - t) * t * cpx + t * t * bx;
					const py = (1 - t) * (1 - t) * ay + 2 * (1 - t) * t * cpy + t * t * by;
					sum += sampleOcc(px, py);
				}
				return sum;
			};
			// Arc geometry of a pair (from the 5' to the 3' base, so that the pairs of one stem,
			// which run side by side, share the meaning of the bend sign) and the side it prefers
			const arcOf = ps => {
				const a = Math.min(ps.i, ps.j), b = Math.max(ps.i, ps.j);
				const ax = coords[a].x, ay = coords[a].y, bx = coords[b].x, by = coords[b].y;
				const mx = (ax + bx) / 2, my = (ay + by) / 2;
				const len = Math.hypot(bx - ax, by - ay) || 1;
				const nx = -(by - ay) / len, ny = (bx - ax) / len;
				const off = len * 0.35;
				const occ1 = arcOcc(ax, ay, mx + nx * off, my + ny * off, bx, by);
				const occ2 = arcOcc(ax, ay, mx - nx * off, my - ny * off, bx, by);
				return { ax, ay, bx, by, mx, my, nx, ny, off, pref: occ1 <= occ2 ? 1 : -1, diff: occ2 - occ1 };
			};
			// Side of each pseudoknot: the one most of its arcs prefer (ties go to the emptier side
			// overall, then to the default side)
			const arcs = new Map(pseudoPairs.map(ps => [ps, arcOf(ps)]));
			const helixSign = pkHelices.map(helix => {
				let votes = 0, diff = 0;
				for (const ps of helix) {
					const arc = arcs.get(ps) || arcOf(ps);
					votes += arc.pref;
					diff += arc.diff;
				}
				return votes > 0 ? 1 : votes < 0 ? -1 : diff >= 0 ? 1 : -1;
			});
			for (const ps of pseudoPairs) {
				const key = pairKey(ps.i, ps.j);
				const arcColor = pkCovMap.get(key) ?? this._probColor(ps.i, ps.j) ?? helixColorMap.get(key) ?? pkColor;
				const strokeW = pkCovMap.has(key) ? pkWidth * 1.5 : pkWidth;
				const { ax, ay, bx, by, mx, my, nx, ny, off, pref } = arcs.get(ps);
				const sign = helixOf.has(key) ? helixSign[helixOf.get(key)] : pref;
				const arcD = `M ${ax} ${ay} Q ${mx + sign * nx * off} ${my + sign * ny * off} ${bx} ${by}`;
				if (pkHelixGlowSet.has(key)) {
					const glow = document.createElementNS(NS, 'path');
					glow.setAttribute('d', arcD);
					glow.style.cssText = `stroke:${_helixColor};stroke-width:${pkWidth * 5};fill:none;stroke-linecap:round;opacity:0.25`;
					g_pk.appendChild(glow);
				}
				const arc = document.createElementNS(NS, 'path');
				arc.setAttribute('d', arcD);
				arc.style.cssText = `stroke:${arcColor};stroke-width:${strokeW};fill:none;stroke-linecap:round;stroke-dasharray:5 3`;
				g_pk.appendChild(arc);
			}
		}
		// Coalesce high-frequency redraws (helix drag / flip, colour pickers) into one per frame
		_renderSoon() {
			if (this._renderPending) return;
			this._renderPending = requestAnimationFrame(() => {
				this._renderPending = 0;
				this._render();
			});
		}
		_startMove(idxs, e) {
			this._beginUndo();
			const coords = this._rna.coords;
			idxs = idxs.filter(i => i < this._rna.n);
			const set = new Set(idxs);
			// Moving the whole selection takes its rotation pivot along
			const pivot = this._selPivot && idxs.length === this._sel.size && idxs.every(i => this._sel.has(i)) ?
				{ x: this._selPivot.x, y: this._selPivot.y } : null;
			this._stretchState = {
				idxs,
				pivot,
				start: this._clientToScene(e.clientX, e.clientY),
				snapCoords: idxs.map(i => ({ x: coords[i].x, y: coords[i].y })),
				lcs: this._rna.helices.filter(h => set.has(h.i) && set.has(h.j)).map(h => ({ lc: h.loopCenter, x: h.loopCenter.x, y: h.loopCenter.y })),
			};
			this._canvas.classList.add('grabbing');
		}
		// Undo / redo of the manual layout edits (positions, loop centres and rotation points).
		// A snapshot is taken when a drag starts and only kept if the drag changed something.
		_snapshot() {
			const r = this._rna;
			if (!r) return null;
			return {
				rna: r,
				coords: r.coords.map(c => ({ x: c.x, y: c.y })),
				lcs: r.helices.map(h => ({ h, x: h.loopCenter.x, y: h.loopCenter.y })),
				hinges: r.hinges ? new Map([...r.hinges].map(([k, v]) => [k, { x: v.x, y: v.y }])) : null,
				sel: new Set(this._sel),
				selPivot: this._selPivot ? { x: this._selPivot.x, y: this._selPivot.y } : null,
				selHinge: this._selHinge,
				pivotUser: this._pivotUser,
			};
		}
		_applySnapshot(s) {
			const r = s.rna;
			s.coords.forEach((c, i) => {
				if (r.coords[i]) {
					r.coords[i].x = c.x;
					r.coords[i].y = c.y;
				}
			});
			s.lcs.forEach(({ h, x, y }) => {
				h.loopCenter.x = x;
				h.loopCenter.y = y;
			});
			r.hinges = s.hinges ? new Map([...s.hinges].map(([k, v]) => [k, { x: v.x, y: v.y }])) : null;
			this._sel = new Set(s.sel);
			this._selPivot = s.selPivot ? { x: s.selPivot.x, y: s.selPivot.y } : null;
			this._selHinge = s.selHinge;
			this._pivotUser = s.pivotUser;
			if (this._selHinge != null && !r.hinges?.has(this._selHinge)) this._selHinge = null;
		}
		_beginUndo() {
			this._pendingUndo = this._snapshot();
			this._outsideAtStart = this._anyOutsideView();
		}
		// Does any base sit outside the visible part of the canvas?
		_anyOutsideView() {
			if (!this._rna) return false;
			const { coords, n } = this._rna;
			const pw = this._canvas.clientWidth,
				ph = this._canvas.clientHeight,
				pad = 30;
			for (let i = 0; i < n; i++) {
				const px = coords[i].x * this._vscale + this._vx;
				const py = coords[i].y * this._vscale + this._vy;
				if (px < pad || px > pw - pad || py < pad || py > ph - pad) return true;
			}
			return false;
		}
		_commitUndo() {
			if (!this._pendingUndo) return;
			(this._undoStack ||= []).push(this._pendingUndo);
			if (this._undoStack.length > 60) this._undoStack.shift();
			this._pendingUndo = null;
			this._redoStack = [];
		}
		// Step back / forward through the manual edits of the structure on screen
		undo() {
			const st = this._undoStack;
			while (st?.length && st[st.length - 1].rna !== this._rna) st.pop();
			const snap = st?.pop();
			if (!snap) return false;
			(this._redoStack ||= []).push(this._snapshot());
			this._applySnapshot(snap);
			this._render();
			return true;
		}
		redo() {
			const st = this._redoStack;
			while (st?.length && st[st.length - 1].rna !== this._rna) st.pop();
			const snap = st?.pop();
			if (!snap) return false;
			(this._undoStack ||= []).push(this._snapshot());
			this._applySnapshot(snap);
			this._render();
			return true;
		}
		// Index i of the backbone link i -> i+1 closest to a scene point, -1 if none is within maxD
		_nearestBackbone(x, y, maxD) {
			const { coords, n } = this._rna;
			const bd = this._rna.baseDisplay;
			let best = -1,
				bestD = maxD;
			for (let i = 0; i < n - 1; i++) {
				if (bd?.[i]?.skip || bd?.[i + 1]?.skip) continue;
				const hg = this._rna.hinges?.get(i);
				const pts = hg ? [coords[i], hg, coords[i + 1]] : [coords[i], coords[i + 1]];
				for (let k = 0; k < pts.length - 1; k++) {
					const ax = pts[k].x,
						ay = pts[k].y,
						dx = pts[k + 1].x - ax,
						dy = pts[k + 1].y - ay;
					const l2 = dx * dx + dy * dy;
					const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
					const d = Math.hypot(x - (ax + t * dx), y - (ay + t * dy));
					if (d < bestD) {
						bestD = d;
						best = i;
					}
				}
			}
			return best;
		}
		// Alt+click on a backbone link puts a rotation point between the two nucleotides: the link
		// bends through it, it can be dragged anywhere, and the chunk that follows it (up to the
		// next rotation point) becomes the selection hinged on it. Alt+click it again to remove it.
		_toggleHinge(i) {
			const rna = this._rna;
			const hinges = rna.hinges || (rna.hinges = new Map());
			this._beginUndo();
			if (hinges.has(i)) {
				hinges.delete(i);
				if (this._selHinge === i) this._selHinge = null;
			} else {
				const a = rna.coords[i],
					b = rna.coords[i + 1];
				hinges.set(i, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
				this._sel.clear();
				let hi = i + 1;
				while (hi < rna.n - 1 && !hinges.has(hi)) hi++;
				for (let k = i + 1; k <= hi; k++)
					if (!rna.baseDisplay?.[k]?.skip) this._sel.add(k);
				this._selHinge = i;
				this._selPivot = { ...hinges.get(i) };
			}
			this._commitUndo();
			this._render();
		}
		// What the Leontis-Westhof symbols mean, shown while they are on screen
		_updateLwLegend() {
			const el = this._lwLegend;
			if (!el) return;
			const on = this._showPairTypes && !this._outlineMode && !this._alnActive && !!this._rna?.lwPairs?.length;
			el.classList.toggle('rv-visible', !!on);
			if (!on) {
				el.innerHTML = '';
				return;
			}
			const col = this._gv('--rv-basepair') || '#1f2328';
			const bg = this._gv('--rv-bg') || '#ffffff';
			const shape = (d, fill) => `<svg width="14" height="14" viewBox="0 0 14 14">${d(fill)}</svg>`;
			const circ = f => `<circle cx="7" cy="7" r="4.6" fill="${f}" stroke="${col}" stroke-width="1.6"/>`;
			const sq = f => `<rect x="2.6" y="2.6" width="8.8" height="8.8" fill="${f}" stroke="${col}" stroke-width="1.6"/>`;
			const tri = f => `<polygon points="7,2 12,11 2,11" fill="${f}" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/>`;
			el.innerHTML = [
				['Watson-Crick edge', circ],
				['Hoogsteen edge', sq],
				['Sugar edge', tri],
			].map(([t, f]) => `<div>${shape(f, col)}${shape(f, bg)}<span>${t}</span></div>`).join('') +
				`<div style="margin-top:4px;color:var(--rv-muted,#656d76)">filled = cis &nbsp; hollow = trans</div>`;
		}
		_updateOverlapStatus() {
			if (!this._sbOverlap) return;
			const c = this._lastClashes || 0;
			this._sbOverlap.style.display = c ? '' : 'none';
			if (this._sbClash) this._sbClash.textContent = `${c} overlap${c !== 1 ? 's' : ''}`;
			if (this._sbMark) {
				this._sbMark.textContent = this._showClashes ? 'hide' : 'show';
				this._sbMark.title = this._showClashes ?
					'Stop marking the overlapping nucleotides' : 'Mark the overlapping nucleotides in the drawing';
			}
		}
		// Mark the nucleotides that overlap, in red. Off by default.
		setShowOverlaps(on = !this._showClashes) {
			this._showClashes = !!on;
			this._render();
			return this._showClashes;
		}
		// A hand-made layout, as a plain object: positions, rotation points, domains and the
		// options that go with them. RFviewJS.looksLikeLayout(text) recognises the saved file.
		exportLayout() {
			const r = this._rna;
			if (!r) return null;
			const f = v => Math.round(v * 100) / 100;
			return {
				rfview: 1,
				id: this._id || this._structures?.[this._currentStructIdx]?.label || null,
				n: r.n,
				algo: r._algo || this._layoutAlgo || null,
				sequence: r.sequence,
				pairs: Array.from(r.pairs),
				coords: r.coords.map(c => [f(c.x), f(c.y)]),
				loopCenters: r.helices.map(h => [h.i, h.j, f(h.loopCenter.x), f(h.loopCenter.y)]),
				hinges: r.hinges ? [...r.hinges].map(([k, q]) => [k, f(q.x), f(q.y)]) : [],
				domains: this._outlineDomains(false).map(d => this._copyOutlineDomain(d)),
				options: {
					domainColors: this._domainColors,
					showPairTypes: this._showPairTypes,
					sequenceView: this._seqViewOn,
				},
			};
		}
		saveLayout() {
			const data = this.exportLayout();
			if (!data) return;
			const name = (data.id || 'RFview_structure').replace(/[^a-zA-Z0-9_\-\.]/g, '_') + '.rfv.json';
			const a = document.createElement('a');
			a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
			a.download = name;
			document.body.appendChild(a);
			a.click();
			document.body.removeChild(a);
			setTimeout(() => URL.revokeObjectURL(a.href), 1000);
		}
		// Put a saved layout back on the structure on screen. When the pairing is not the same -
		// another structure of the same length, another folding of it - the positions whose
		// pairing did not change are kept and the rest comes from a fresh layout of the structure
		// on screen, rigidly fitted onto the kept ones; overlaps that leaves are then relaxed.
		loadLayout(data) {
			if (typeof data === 'string') data = JSON.parse(data);
			if (!data || data.rfview !== 1 || !Array.isArray(data.coords))
				throw new Error('Not an RFview layout file.');
			const r = this._rna;
			if (!r) throw new Error('No structure loaded - load one first, then its layout.');
			if (data.n !== r.n)
				throw new Error(`This layout is for ${data.n} nucleotides, the structure on screen has ${r.n}.`);
			this._beginUndo();
			const target = data.coords.map(([x, y]) => ({ x, y }));
			const same = Array.isArray(data.pairs) && data.pairs.every((q, i) => q === r.pairs[i]);
			let kept = r.n;
			if (same) {
				r.coords.forEach((c, i) => {
					c.x = target[i].x;
					c.y = target[i].y;
				});
			} else {
				const keep = [];
				for (let i = 0; i < r.n; i++)
					if (!Array.isArray(data.pairs) || data.pairs[i] === r.pairs[i]) keep.push(i);
				kept = keep.length;
				const fresh = this._freshCoords();
				const T = fresh && keep.length > 1 ? this._fitPoints(keep.map(i => fresh[i]), keep.map(i => target[i])) : null;
				const keepSet = new Set(keep);
				r.coords.forEach((c, i) => {
					const q = keepSet.has(i) || !T ? target[i] : T(fresh[i]);
					c.x = q.x;
					c.y = q.y;
				});
				if (T) {
					const free = new Set();
					for (let i = 0; i < r.n; i++)
						if (!keepSet.has(i)) free.add(i);
					this._pullTogether(free, fresh.map(q => T(q)));
				}
			}
			const lc = new Map((data.loopCenters || []).map(([i, j, x, y]) => [i + ',' + j, { x, y }]));
			for (const h of r.helices) {
				const q = lc.get(h.i + ',' + h.j);
				if (q) {
					h.loopCenter.x = q.x;
					h.loopCenter.y = q.y;
				} else {
					const t = Math.max(0, this._helixLen(h.i, h.j) - 1);
					h.loopCenter.x = (r.coords[h.i + t].x + r.coords[h.j - t].x) / 2;
					h.loopCenter.y = (r.coords[h.i + t].y + r.coords[h.j - t].y) / 2;
				}
			}
			r.hinges = (data.hinges || []).length ?
				new Map(data.hinges.filter(([k]) => k < r.n - 1).map(([k, x, y]) => [k, { x, y }])) : null;
			if (Array.isArray(data.domains)) this.setOutlineDomains(data.domains);
			const o = data.options || {};
			if (o.showPairTypes != null) this._showPairTypes = !!o.showPairTypes;
			if (o.sequenceView != null) this._seqViewOn = !!o.sequenceView;
			if (o.domainColors != null) this.setDomainColors(!!o.domainColors);
			this._sel.clear();
			this._selPivot = null;
			this._selHinge = null;
			this._commitUndo();
			this._render();
			if (!same) this.relaxLayout();
			this.fit();
			return same ? '' :
				`Layout transferred: ${kept} of ${r.n} positions pair as they did, the other ${r.n - kept} were laid out again`;
		}
		// After a transfer: the stretches that were laid out again start wherever the fresh layout
		// put them, which is rarely next to the kept ends they have to join. Pull them onto those
		// ends - bonds at the length the engine gives them, the helices among them kept rigid.
		_pullTogether(free, ref, iters = 200) {
			const { coords, n, pairs } = this._rna;
			const d0 = (i, j) => Math.hypot(ref[i].x - ref[j].x, ref[i].y - ref[j].y);
			const bonds = [];
			for (let i = 0; i < n - 1; i++)
				if (free.has(i) || free.has(i + 1)) bonds.push([i, i + 1, d0(i, i + 1)]);
			for (let i = 0; i < n; i++)
				if (pairs[i] > i && (free.has(i) || free.has(pairs[i]))) bonds.push([i, pairs[i], d0(i, pairs[i])]);
			if (!bonds.length) return;
			const blocks = this._rna.helices.map(h => {
				const len = this._helixLen(h.i, h.j);
				const idx = [];
				for (let k = 0; k < len; k++) idx.push(h.i + k, h.j - k);
				return idx;
			}).filter(idx => idx.length > 3 && idx.every(i => free.has(i)))
				.map(idx => ({ idx, home: idx.map(i => ({ x: coords[i].x, y: coords[i].y })) }));
			for (let it = 0; it < iters; it++) {
				for (const [i, j, rest] of bonds) {
					const dx = coords[j].x - coords[i].x,
						dy = coords[j].y - coords[i].y;
					const d = Math.hypot(dx, dy) || 1e-6;
					const fi = free.has(i),
						fj = free.has(j);
					const k = (d - rest) / d * (fi && fj ? 0.5 : 1);
					if (fi) {
						coords[i].x += dx * k;
						coords[i].y += dy * k;
					}
					if (fj) {
						coords[j].x -= dx * k;
						coords[j].y -= dy * k;
					}
				}
				for (const b of blocks) this._fitBlock(b, 1);
			}
		}
		// Move the bases of a rigid block back onto a rigid copy of its shape (2D shape matching)
		_fitBlock(b, w = 0.8, free = null) {
			const coords = this._rna.coords;
			const m = b.idx.length;
			let cx = 0, cy = 0, hx = 0, hy = 0;
			for (let k = 0; k < m; k++) {
				cx += coords[b.idx[k]].x;
				cy += coords[b.idx[k]].y;
				hx += b.home[k].x;
				hy += b.home[k].y;
			}
			cx /= m;
			cy /= m;
			hx /= m;
			hy /= m;
			let num = 0, den = 0;
			for (let k = 0; k < m; k++) {
				const ax = b.home[k].x - hx,
					ay = b.home[k].y - hy,
					bx = coords[b.idx[k]].x - cx,
					by = coords[b.idx[k]].y - cy;
				num += ax * by - ay * bx;
				den += ax * bx + ay * by;
			}
			const th = Math.atan2(num, den),
				ct = Math.cos(th),
				st = Math.sin(th);
			for (let k = 0; k < m; k++) {
				const i = b.idx[k];
				if (free && !free(i)) continue;
				const ax = b.home[k].x - hx,
					ay = b.home[k].y - hy;
				coords[i].x += (cx + ax * ct - ay * st - coords[i].x) * w;
				coords[i].y += (cy + ax * st + ay * ct - coords[i].y) * w;
			}
		}
		// Coordinates the layout engine gives for the structure on screen, untouched by any edit
		_freshCoords() {
			const rec = this._structures?.[this._currentStructIdx];
			if (!rec?.structure) return null;
			try {
				return this._computeLayout(rec.sequence, rec.structure, null, null)?.coords || null;
			} catch (e) {
				return null;
			}
		}
		// Rigid transform (rotation, uniform scale, translation) taking the points a onto b
		_fitPoints(a, b) {
			const mean = ps => ps.reduce((m, q) => (m.x += q.x / ps.length, m.y += q.y / ps.length, m), { x: 0, y: 0 });
			const ca = mean(a),
				cb = mean(b);
			let num = 0, den = 0, sa = 0, sb = 0;
			for (let k = 0; k < a.length; k++) {
				const ax = a[k].x - ca.x,
					ay = a[k].y - ca.y,
					bx = b[k].x - cb.x,
					by = b[k].y - cb.y;
				num += ax * by - ay * bx;
				den += ax * bx + ay * by;
				sa += ax * ax + ay * ay;
				sb += bx * bx + by * by;
			}
			const th = Math.atan2(num, den),
				ct = Math.cos(th),
				st = Math.sin(th);
			const sc = Math.min(2, Math.max(0.5, sa > 1e-9 ? Math.sqrt(sb / sa) : 1));
			return q => ({
				x: cb.x + sc * ((q.x - ca.x) * ct - (q.y - ca.y) * st),
				y: cb.y + sc * ((q.x - ca.x) * st + (q.y - ca.y) * ct),
			});
		}
		// Index lists of the domains that are locked: each one moves as a single rigid block
		_lockedBlocks() {
			if (!this._rna) return [];
			const out = [];
			for (const dom of this._outlineDomains(false)) {
				if (!dom.locked) continue;
				const idx = [];
				for (const rg of dom.ranges) {
					const r = this._outlineRange(rg);
					if (r) for (let i = r[0]; i <= r[1]; i++)
						if (!this._rna.baseDisplay?.[i]?.skip) idx.push(i);
				}
				if (idx.length > 1) out.push(idx);
			}
			return out;
		}
		_lockedBlockOf(i) {
			return this._lockedBlocks().find(b => b.includes(i)) || null;
		}
		// Bases drawn on top of each other. Neighbours along the backbone and paired bases are
		// meant to sit close, so only the others count. Uniform grid, so this stays O(n).
		_clashPairs(minD = this._gvn('--rv-base-radius', BASE_R) * 2 * 1.05) {
			const r = this._rna;
			if (!r) return [];
			const { coords, n, pairs } = r;
			const bd = r.baseDisplay;
			const cell = minD,
				grid = new Map();
			const key = (gx, gy) => gx + ',' + gy;
			for (let i = 0; i < n; i++) {
				if (bd?.[i]?.skip) continue;
				const k = key(Math.floor(coords[i].x / cell), Math.floor(coords[i].y / cell));
				(grid.get(k) || grid.set(k, []).get(k)).push(i);
			}
			const out = [];
			for (let i = 0; i < n; i++) {
				if (bd?.[i]?.skip) continue;
				const gx = Math.floor(coords[i].x / cell),
					gy = Math.floor(coords[i].y / cell);
				for (let ax = -1; ax <= 1; ax++)
					for (let ay = -1; ay <= 1; ay++)
						for (const j of grid.get(key(gx + ax, gy + ay)) || []) {
							if (j <= i || j === i + 1 || pairs[i] === j) continue;
							const d = Math.hypot(coords[i].x - coords[j].x, coords[i].y - coords[j].y);
							if (d < minD) out.push([i, j, d]);
						}
			}
			return out;
		}
		// Push the overlapping parts apart without breaking the drawing: the helices keep their
		// shape (each one is matched back onto a rigid copy of itself), the backbone and the pairs
		// keep the lengths they had, and a selection, if there is one, is held in place. Gauss-
		// Seidel, like a position-based dynamics solver - no global layout is recomputed.
		relaxLayout(iterations = 250) {
			const r = this._rna;
			if (!r) return 0;
			const { coords, n, pairs } = r;
			const minD = this._gvn('--rv-base-radius', BASE_R) * 2 * 1.05;
			const bd = r.baseDisplay;
			const pinned = this._sel.size > 1 ? this._sel : null; // what the user placed stays put
			const locked = this._lockedBlocks();
			// First pass holds everything that is paired still, so that only the loops and the
			// linkers move: a crowded corner usually opens up without touching the structure at
			// all. Only if overlaps are left does the second pass let the helices move too.
			const loopsOnly = new Set(pinned || []);
			for (let i = 0; i < n; i++)
				if (pairs[i] >= 0) loopsOnly.add(i);
			let held = loopsOnly;
			this._beginUndo();
			const start = coords.map(c => ({ x: c.x, y: c.y }));
			const free = i => !(held?.has(i) || bd?.[i]?.skip);
			const move = (i, dx, dy) => {
				if (!free(i)) return;
				coords[i].x += dx;
				coords[i].y += dy;
			};
			// A helix is rigid and is pushed as one piece; the bases of a loop move on their own
			const group = new Int32Array(n).fill(-1);
			let bonds = [],
				helices = [];
			// Which bonds there are, and how long they are to start with. A bond with an unpaired
			// end belongs to a loop or a linker: those are allowed to stretch (up to LOOSE_MAX of
			// their length) to make room, which is what opens a crowded drawing up. Bonds inside
			// the structure keep the length they have.
			const LOOSE_MAX = 1.7;
			const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
			const bondIdx = [];
			for (let i = 0; i < n - 1; i++) {
				if (bd?.[i]?.skip || bd?.[i + 1]?.skip) continue;
				bondIdx.push([i, i + 1, !(pairs[i] >= 0) || !(pairs[i + 1] >= 0)]);
			}
			for (let i = 0; i < n; i++)
				if (pairs[i] > i) bondIdx.push([i, pairs[i], false]);
			const natural = bondIdx.map(([i, j]) => dist(start[i], start[j]));
			// Rest lengths and helix shapes are read off the drawing as it is now, and taken again
			// at the start of every round: that releases the strain the constraints have built up,
			// which is what gets the solver off a half-resolved overlap.
			const capture = () => {
				// Re-reading the rest length from the drawing would let the pushing stretch a loop
				// a little further every round: a loose bond is capped at LOOSE_MAX of the length
				// it had when the relaxation started.
				bonds = bondIdx.map(([i, j, loose], k) => {
					const cur = dist(coords[i], coords[j]);
					return [i, j, loose ? Math.min(cur, natural[k] * LOOSE_MAX) : cur];
				});
			};
			// The shape a helix is held to is read once, before anything moves: re-reading it
			// every round would let each round's small deformation become the new truth.
			helices = r.helices.map(h => {
				const len = this._helixLen(h.i, h.j);
				const idx = [];
				for (let k = 0; k < len; k++) idx.push(h.i + k, h.j - k);
				return { idx, home: idx.map(i => ({ x: start[i].x, y: start[i].y })) };
			}).filter(h => h.idx.length > 3);
			// A locked domain is rigid too, and comes last so that it wins over its helices
			for (const idx of locked) helices.push({ idx, home: idx.map(i => ({ x: start[i].x, y: start[i].y })) });
			helices.forEach((h, k) => h.idx.forEach(i => group[i] = k));
			const satisfy = () => {
				// 2. put the backbone and the pairs back to the lengths they had
				for (let pass = 0; pass < 6; pass++)
					for (const [i, j, rest] of bonds) {
						const dx = coords[j].x - coords[i].x,
							dy = coords[j].y - coords[i].y;
						const d = Math.hypot(dx, dy) || 1e-6;
						const k = (d - rest) / d * 0.5;
						move(i, dx * k, dy * k);
						move(j, -dx * k, -dy * k);
					}
				// 3. square every helix back onto a rigid copy of itself (2D shape matching)
				for (const h of helices) {
					let cx = 0, cy = 0, hx = 0, hy = 0;
					for (let k = 0; k < h.idx.length; k++) {
						cx += coords[h.idx[k]].x;
						cy += coords[h.idx[k]].y;
						hx += h.home[k].x;
						hy += h.home[k].y;
					}
					cx /= h.idx.length;
					cy /= h.idx.length;
					hx /= h.idx.length;
					hy /= h.idx.length;
					let num = 0, den = 0;
					for (let k = 0; k < h.idx.length; k++) {
						const ax = h.home[k].x - hx,
							ay = h.home[k].y - hy,
							bx = coords[h.idx[k]].x - cx,
							by = coords[h.idx[k]].y - cy;
						num += ax * by - ay * bx;
						den += ax * bx + ay * by;
					}
					const th = Math.atan2(num, den),
						ct = Math.cos(th),
						st = Math.sin(th);
					for (let k = 0; k < h.idx.length; k++) {
						const ax = h.home[k].x - hx,
							ay = h.home[k].y - hy;
						const tx = cx + ax * ct - ay * st,
							ty = cy + ax * st + ay * ct;
						move(h.idx[k], (tx - coords[h.idx[k]].x) * 0.8, (ty - coords[h.idx[k]].y) * 0.8);
					}
				}
			};
			let clashes = this._clashPairs(minD);
			const before = clashes.length;
			const ROUND = 25;
			// Overlaps inside one helix cannot be undone by pushing, since a helix is kept rigid:
			// stop as soon as a round stops making progress instead of spinning to the cap.
			let stuck = 0;
			for (let phase = 0; phase < 2 && clashes.length; phase++) {
				held = phase ? pinned : loopsOnly;
				stuck = 0;
				const atPhaseStart = phase ? null : coords.map(c => ({ x: c.x, y: c.y }));
				const clashesAtStart = clashes.length;
				for (let done = 0; done < iterations && clashes.length; done += ROUND) {
					const was = clashes.length;
					capture();
					for (let it = 0; it < ROUND && clashes.length; it++) {
						// 1. push the overlapping parts apart
						const gc = helices.map(h => {
							let x = 0, y = 0;
							for (const i of h.idx) {
								x += coords[i].x;
								y += coords[i].y;
							}
							return { x: x / h.idx.length, y: y / h.idx.length };
						});
						const dsp = new Float64Array(2 * n);
						for (const [i, j] of clashes) {
							let dx = coords[j].x - coords[i].x,
								dy = coords[j].y - coords[i].y;
							const d = Math.hypot(dx, dy);
							if (d < minD * 0.2) { // (almost) on top of each other: separate the two pieces
								const a = group[i] >= 0 ? gc[group[i]] : coords[i],
									b = group[j] >= 0 ? gc[group[j]] : coords[j];
								dx = b.x - a.x;
								dy = b.y - a.y;
								const g = Math.hypot(dx, dy);
								if (g > 1e-6) {
									dx /= g;
									dy /= g;
								} else {
									dx = Math.cos(i * 2.399);
									dy = Math.sin(i * 2.399);
								}
							} else {
								dx /= d;
								dy /= d;
							}
							const push = (minD * 1.25 - d) * 0.6; // aim past the limit, so it settles clear of it
							dsp[2 * i] -= dx * push;
							dsp[2 * i + 1] -= dy * push;
							dsp[2 * j] += dx * push;
							dsp[2 * j + 1] += dy * push;
						}
						const gsum = helices.map(() => ({ x: 0, y: 0 }));
						for (let i = 0; i < n; i++) {
							const g = group[i];
							if (g >= 0) {
								gsum[g].x += dsp[2 * i];
								gsum[g].y += dsp[2 * i + 1];
							}
						}
						for (let i = 0; i < n; i++) {
							const g = group[i];
							if (g < 0) move(i, dsp[2 * i], dsp[2 * i + 1]);
							else move(i, gsum[g].x / helices[g].idx.length, gsum[g].y / helices[g].idx.length);
						}
						satisfy();
						clashes = this._clashPairs(minD);
						// Give the loops and linkers around what is still overlapping a little more
						// slack, so a crowded corner opens up instead of only shoving bases around.
						// Only there, and never past LOOSE_MAX of the length they had.
						const hot = new Set();
						for (const [i, j] of clashes) {
							hot.add(i);
							hot.add(j);
						}
						for (let k = 0; k < bonds.length; k++) {
							if (!bondIdx[k][2] || (!hot.has(bonds[k][0]) && !hot.has(bonds[k][1]))) continue;
							if (bonds[k][2] < natural[k] * LOOSE_MAX)
								bonds[k][2] = Math.min(natural[k] * LOOSE_MAX, bonds[k][2] * 1.05);
						}
					}
					// The first pass gives up at once when it makes no headway: it cannot separate
					// two helices, and there is no point stretching the loops around them for it.
					if (clashes.length >= was && ++stuck > (phase ? 1 : 0)) break;
					if (clashes.length < was) stuck = 0;
				}
				// The loops could not do it on their own: put them back where they were rather
				// than leave them stretched for nothing, and let the second pass start clean.
				if (atPhaseStart && clashes.length >= clashesAtStart) {
					atPhaseStart.forEach((q, i) => {
						coords[i].x = q.x;
						coords[i].y = q.y;
					});
					clashes = this._clashPairs(minD);
				}
			}
			// Settle: with nothing left to push apart, let the bonds and the helices finish
			// restoring themselves, or the last push leaves the loops slightly stretched. Any
			// step that brings an overlap back is rolled back.
			if (!clashes.length) {
				const keep = coords.map(c => ({ x: c.x, y: c.y }));
				capture();
				for (let it = 0; it < 12; it++) {
					satisfy();
					if (this._clashPairs(minD).length) {
						keep.forEach((c, i) => {
							coords[i].x = c.x;
							coords[i].y = c.y;
						});
						break;
					}
					keep.forEach((c, i) => {
						c.x = coords[i].x;
						c.y = coords[i].y;
					});
				}
			}
			// Finish with an exact rigid fit, so that no ladder is left slightly out of shape by
			// the damped passes above. Rolled back if it would bring an overlap back.
			{
				const snap = coords.map(c => ({ x: c.x, y: c.y }));
				for (const h of helices) this._fitBlock(h, 1, free);
				if (this._clashPairs(minD).length > clashes.length)
					snap.forEach((q, i) => {
						coords[i].x = q.x;
						coords[i].y = q.y;
					});
			}
			// Loop centres and rotation points follow their helix / their link
			for (const h of r.helices) {
				const len = this._helixLen(h.i, h.j);
				const t = len > 1 ? len - 1 : 0;
				h.loopCenter.x = (coords[h.i + t].x + coords[h.j - t].x) / 2;
				h.loopCenter.y = (coords[h.i + t].y + coords[h.j - t].y) / 2;
			}
			if (r.hinges)
				for (const [k, hg] of r.hinges)
					r.hinges.set(k, { x: hg.x + coords[k].x - start[k].x, y: hg.y + coords[k].y - start[k].y });
			this._commitUndo();
			this._render();
			return before - clashes.length;
		}
		// Sequence strip at the bottom: the letters coloured by domain, click / drag to select
		// (Ctrl adds, Alt removes, Shift extends), like the sequence viewer of PyMOL.
		toggleSeqView(on = !this._seqViewOn) {
			this._seqViewOn = !!on;
			this._renderSeqView();
			return this._seqViewOn;
		}
		_bindSeqView(btn) {
			btn?.addEventListener('click', () => this.toggleSeqView());
			const el = this._seqView;
			if (!el) return;
			const at = e => {
				const t = e.target.closest?.('[data-sidx]');
				return t ? parseInt(t.getAttribute('data-sidx')) : -1;
			};
			el.addEventListener('mousedown', e => {
				const i = at(e);
				if (i < 0 || !this._rna) return;
				e.preventDefault();
				const mode = (e.ctrlKey || e.metaKey) ? 'add' : e.altKey ? 'sub' : 'set';
				this._beginUndo();
				if (e.shiftKey && this._seqAnchor != null) {
					this._seqSelRange(this._seqAnchor, i, mode === 'sub' ? 'sub' : 'add');
					this._commitUndo();
					this._renderSoon();
					return;
				}
				if (mode === 'set') {
					this._sel.clear();
					this._selHinge = null;
					if (!this._pivotUser) this._selPivot = null;
				}
				this._seqDrag = { from: i, mode };
				this._seqAnchor = i;
				this._seqSelRange(i, i, mode === 'sub' ? 'sub' : 'add');
				this._renderSoon();
			});
			// ponytail: the whole strip is rebuilt on each covered base, rAF-throttled like
			// every other drag here. Switch to toggling the classes if it ever drags heavily.
			el.addEventListener('mouseover', e => {
				if (!this._seqDrag) return;
				const i = at(e);
				if (i < 0) return;
				if (this._seqDrag.mode === 'set') this._sel.clear();
				this._seqSelRange(this._seqDrag.from, i, this._seqDrag.mode === 'sub' ? 'sub' : 'add');
				this._renderSoon();
			});
		}
		_seqSelRange(a, b, mode) {
			const [lo, hi] = a <= b ? [a, b] : [b, a];
			for (let i = lo; i <= hi; i++) {
				if (this._rna.baseDisplay?.[i]?.skip) continue;
				if (mode === 'sub') this._sel.delete(i);
				else this._sel.add(i);
			}
		}
		_renderSeqView() {
			const el = this._seqView;
			if (!el) return;
			el.classList.toggle('rv-visible', !!this._seqViewOn && !!this._rna);
			if (!this._seqViewOn || !this._rna) {
				el.innerHTML = '';
				return;
			}
			const { n, sequence } = this._rna;
			const labels = this._outlineLabels();
			const dom = this._domainColorByIndex(true);
			// Ruler: every label that is a multiple of ten, ending on its own base
			const cells = new Array(n).fill(' ');
			for (let i = 0; i < n; i++) {
				if (labels[i] % 10) continue;
				const t = String(labels[i]);
				const st = Math.max(0, i - t.length + 1);
				for (let k = 0; k < t.length && st + k < n; k++) cells[st + k] = t[k];
			}
			const skip = this._rna.baseDisplay;
			const chars = [];
			for (let i = 0; i < n; i++) {
				const cls = 'rv-seq-ch' + (this._sel.has(i) ? ' rv-seq-sel' : '') + (skip?.[i]?.skip ? ' rv-seq-skip' : '');
				const col = dom?.[i] ? ` style="color:${escHtml(dom[i])}"` : '';
				chars.push(`<span class="${cls}" data-sidx="${i}"${col}>${escHtml(sequence[i] || '-')}</span>`);
			}
			el.innerHTML = `<div class="rv-seq-ruler">${escHtml(cells.join(''))}</div><div>${chars.join('')}</div>`;
			// Follow a selection made in the drawing, but never fight the user scrolling the strip
			const key = this._sel.size ? Math.min(...this._sel) + ':' + this._sel.size : '';
			if (key && key !== this._seqScrollKey && !this._seqDrag) {
				const first = el.querySelector('.rv-seq-sel');
				if (first && el.scrollWidth > el.clientWidth)
					el.scrollLeft = Math.max(0, first.offsetLeft - el.clientWidth / 2);
			}
			this._seqScrollKey = key;
		}
		// Colour of each base taken from the domains of the Outline tab (later domains win),
		// null when domain colouring is off, has no domains, or the outline view draws them itself
		_domainColorByIndex(always = false) {
			if (!this._rna || (!always && (!this._domainColors || this._outlineMode))) return null;
			const doms = this._outlineDomains(false);
			if (!doms.length) return null;
			const out = new Array(this._rna.n).fill(null);
			for (const dom of doms)
				for (const rg of dom.ranges) {
					const r = this._outlineRange(rg);
					if (r) for (let i = r[0]; i <= r[1]; i++) out[i] = dom.color;
				}
			return out;
		}
		// Turn the current selection into a named, coloured domain
		addDomainFromSelection() {
			if (!this._rna || !this._sel.size) return null;
			const labels = this._outlineLabels();
			const idx = [...this._sel].filter(i => i < this._rna.n).sort((a, b) => a - b);
			const doms = this._outlineDomains(false);
			const pal = RFviewJS.OUTLINE_PALETTE;
			const ranges = [];
			idx.forEach((i, k) => {
				if (k && i === idx[k - 1] + 1) ranges[ranges.length - 1][1] = labels[i];
				else ranges.push([labels[i], labels[i]]);
			});
			const dom = this.addOutlineDomain({ ranges, color: pal[doms.length % pal.length] });
			if (dom && !this._domainColors && !this._outlineMode) this.setDomainColors(true);
			else if (dom && this._outlineMode) this._renderSoon();
			return dom;
		}
		// Show / hide the domain colours on the backbone
		setDomainColors(on) {
			this._domainColors = !!on;
			const chk = this._settingsPanel?.querySelector('.rv-set-domcolors');
			if (chk) chk.checked = this._domainColors;
			this._syncOutlineTab();
			this._updateOutlineLegend();
			this._render();
		}
		// Number of stacked pairs of the helix that starts at (i, j)
		_helixLen(i, j) {
			const { pairs } = this._rna;
			let len = 0;
			while (i + len < j - len && pairs[i + len] === j - len) len++;
			return len;
		}
		// Helices the selection reaches into (one selected base is enough: a box drawn around a
		// hairpin rarely covers both strands of its stem down to the last pair)
		_selectedHelices() {
			const r = this._rna;
			if (!r || !this._sel.size) return [];
			return r.helices.filter(h => {
				const len = this._helixLen(h.i, h.j);
				if (len < 2) return false;
				for (let k = 0; k < len; k++)
					if (this._sel.has(h.i + k) || this._sel.has(h.j - k)) return true;
				return false;
			});
		}
		// Re-lay those helices as a regular ladder: both ends of the axis stay where they are, the
		// pairs in between are evenly spaced along it and squared up, at the helix' mean pair width.
		_straightenSelection() {
			const hs = this._selectedHelices();
			if (!hs.length) return 0;
			this._beginUndo();
			const c = this._rna.coords;
			const mid = (a, b) => ({ x: (c[a].x + c[b].x) / 2, y: (c[a].y + c[b].y) / 2 });
			// First square the axis of the leading helix to the nearest 45 degrees and swing
			// everything that is selected with it - the layouts already draw regular ladders, so
			// without this the button would do nothing at all on a freshly laid out structure.
			const a0 = hs[0],
				aLen = this._helixLen(a0.i, a0.j);
			const p0 = mid(a0.i, a0.j),
				p1 = mid(a0.i + aLen - 1, a0.j - aLen + 1);
			const step = Math.PI / 4;
			const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
			const da = Math.round(ang / step) * step - ang;
			if (Math.abs(da) > 1e-4) {
				const idx = new Set(this._sel);
				for (const h of hs) {
					const L = this._helixLen(h.i, h.j);
					for (let k = 0; k < L; k++) {
						idx.add(h.i + k);
						idx.add(h.j - k);
					}
				}
				const ca = Math.cos(da),
					sa = Math.sin(da);
				const rot = q => ({
					x: p0.x + (q.x - p0.x) * ca - (q.y - p0.y) * sa,
					y: p0.y + (q.x - p0.x) * sa + (q.y - p0.y) * ca
				});
				for (const i of idx) {
					const q = rot(c[i]);
					c[i].x = q.x;
					c[i].y = q.y;
				}
				for (const h of this._rna.helices) {
					if (!idx.has(h.i) || !idx.has(h.j)) continue;
					const q = rot(h.loopCenter);
					h.loopCenter.x = q.x;
					h.loopCenter.y = q.y;
				}
				if (this._rna.hinges)
					for (const [k, hg] of this._rna.hinges)
						if (idx.has(k) && idx.has(k + 1)) this._rna.hinges.set(k, rot(hg));
				if (this._selHinge != null && this._rna.hinges?.has(this._selHinge))
					this._selPivot = { ...this._rna.hinges.get(this._selHinge) };
				else if (this._selPivot) this._selPivot = rot(this._selPivot);
			}
			for (const h of hs) {
				const len = this._helixLen(h.i, h.j);
				const i = h.i,
					j = h.j;
				const m0 = { x: (c[i].x + c[j].x) / 2, y: (c[i].y + c[j].y) / 2 };
				const m1 = { x: (c[i + len - 1].x + c[j - len + 1].x) / 2, y: (c[i + len - 1].y + c[j - len + 1].y) / 2 };
				const axLen = Math.hypot(m1.x - m0.x, m1.y - m0.y);
				if (!axLen) continue;
				const ax = (m1.x - m0.x) / axLen,
					ay = (m1.y - m0.y) / axLen;
				const px = -ay,
					py = ax;
				let w = 0;
				for (let k = 0; k < len; k++) w += Math.hypot(c[i + k].x - c[j - k].x, c[i + k].y - c[j - k].y);
				w /= 2 * len; // half width
				const side = ((c[i].x - m0.x) * px + (c[i].y - m0.y) * py) >= 0 ? 1 : -1;
				const rise = axLen / (len - 1);
				for (let k = 0; k < len; k++) {
					const mx = m0.x + ax * rise * k,
						my = m0.y + ay * rise * k;
					c[i + k].x = mx + px * side * w;
					c[i + k].y = my + py * side * w;
					c[j - k].x = mx - px * side * w;
					c[j - k].y = my - py * side * w;
				}
				h.loopCenter.x = m1.x;
				h.loopCenter.y = m1.y;
			}
			this._commitUndo();
			this._render();
			return hs.length;
		}
		// Hinge of a selection: the end that stays attached to the rest of the chain,
		// so that rotating bends the backbone there. Falls back to the box center.
		_defaultPivot(sorted, bb) {
			const coords = this._rna.coords;
			for (const i of sorted)
				if (i > 0 && !this._sel.has(i - 1)) return { x: coords[i].x, y: coords[i].y };
			for (let k = sorted.length - 1; k >= 0; k--) {
				const i = sorted[k];
				if (i < this._rna.n - 1 && !this._sel.has(i + 1)) return { x: coords[i].x, y: coords[i].y };
			}
			return { x: (bb.minX + bb.maxX) / 2, y: (bb.minY + bb.maxY) / 2 };
		}
		// Dashed box around the current selection, with a rotation handle and a draggable pivot.
		// Lives outside .rv-scene (which _render() empties), under the same pan/zoom transform.
		_refreshSelUI() {
			const g = this._selUI;
			if (!g) return;
			g.innerHTML = '';
			if (this._outlineMode) return; // the outline view has its own domain handles
			const idxs = this._rna ? [...this._sel].filter(i => i < this._rna.n).sort((a, b) => a - b) : [];
			if (!idxs.length) {
				this._selPivot = null;
				this._pivotUser = false;
				this._selHinge = null;
				return;
			}
			const coords = this._rna.coords;
			let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
			for (const i of idxs) {
				minX = Math.min(minX, coords[i].x);
				maxX = Math.max(maxX, coords[i].x);
				minY = Math.min(minY, coords[i].y);
				maxY = Math.max(maxY, coords[i].y);
			}
			const pad = BASE_R * 1.7;
			const bb = { minX: minX - pad, minY: minY - pad, maxX: maxX + pad, maxY: maxY + pad };
			if (!this._selPivot) this._selPivot = this._defaultPivot(idxs, bb);
			const s = 1 / (this._vscale || 1); // handles keep a constant on-screen size
			const mk = (tag, cls, attrs) => {
				const el = document.createElementNS(NS, tag);
				el.setAttribute('class', cls);
				for (const k in attrs) el.setAttribute(k, attrs[k]);
				g.appendChild(el);
				return el;
			};
			mk('rect', 'rv-sel-box', {
				x: bb.minX, y: bb.minY, width: bb.maxX - bb.minX, height: bb.maxY - bb.minY, 'stroke-width': 1.2 * s
			});
			// Rotation handle, just outside the top-right corner
			const hr = 10 * s,
				hx = bb.maxX + hr,
				hy = bb.minY - hr;
			mk('line', 'rv-sel-box', { x1: bb.maxX, y1: bb.minY, x2: hx, y2: hy, 'stroke-width': 1.2 * s });
			mk('circle', 'rv-sel-rot', { cx: hx, cy: hy, r: hr, 'stroke-width': 1.5 * s });
			const ar = hr * 0.52,
				a0 = -2.2,
				a1 = 1.8;
			mk('path', 'rv-sel-rot-arrow', {
				d: `M${hx + ar * Math.cos(a0)},${hy + ar * Math.sin(a0)}A${ar},${ar} 0 1 1 ${hx + ar * Math.cos(a1)},${hy + ar * Math.sin(a1)}`,
				'stroke-width': 1.5 * s
			});
			const ex = hx + ar * Math.cos(a1),
				ey = hy + ar * Math.sin(a1),
				tw = hr * 0.42;
			mk('polygon', 'rv-sel-rot-head', {
				points: [
					[ex - Math.sin(a1) * tw * 1.5, ey + Math.cos(a1) * tw * 1.5],
					[ex + Math.cos(a1) * tw, ey + Math.sin(a1) * tw],
					[ex - Math.cos(a1) * tw, ey - Math.sin(a1) * tw]
				].map(q => q.join(',')).join(' ')
			});
			// Straighten handle, only when the selection holds a full helix
			if (this._selectedHelices().length) {
				const sx = bb.minX - hr,
					sy = bb.minY - hr;
				mk('line', 'rv-sel-box', { x1: bb.minX, y1: bb.minY, x2: sx, y2: sy, 'stroke-width': 1.2 * s });
				mk('circle', 'rv-sel-straight', { cx: sx, cy: sy, r: hr, 'stroke-width': 1.5 * s });
				const lw = hr * 0.52;
				mk('path', 'rv-sel-rot-arrow', {
					d: `M${sx - lw},${sy - lw}L${sx - lw},${sy + lw}M${sx + lw},${sy - lw}L${sx + lw},${sy + lw}` +
						`M${sx - lw},${sy - lw * 0.45}L${sx + lw},${sy - lw * 0.45}M${sx - lw},${sy + lw * 0.45}L${sx + lw},${sy + lw * 0.45}`,
					'stroke-width': 1.3 * s
				});
			}
			// Drag cross, bottom-left: moves the selection (so does dragging a selected base)
			{
				const mx = bb.minX - hr,
					my = bb.maxY + hr;
				mk('line', 'rv-sel-box', { x1: bb.minX, y1: bb.maxY, x2: mx, y2: my, 'stroke-width': 1.2 * s });
				mk('circle', 'rv-sel-move', { cx: mx, cy: my, r: hr, 'stroke-width': 1.5 * s });
				const L = hr * 0.74,
					hh = L * 0.40,
					aw = L * 0.10,
					bw = L * 0.40;
				const pts = [
					[0, -L], [bw, -(L - hh)], [aw, -(L - hh)], [aw, -aw], [L - hh, -aw], [L - hh, -bw],
					[L, 0], [L - hh, bw], [L - hh, aw], [aw, aw], [aw, L - hh], [bw, L - hh],
					[0, L], [-bw, L - hh], [-aw, L - hh], [-aw, aw], [-(L - hh), aw], [-(L - hh), bw],
					[-L, 0], [-(L - hh), -bw], [-(L - hh), -aw], [-aw, -aw], [-aw, -(L - hh)], [-bw, -(L - hh)]
				];
				mk('polygon', 'rv-sel-move-ico', { points: pts.map(([px0, py0]) => `${mx + px0},${my + py0}`).join(' ') });
			}
			// Pivot: where the bend happens, draggable
			const pv = this._selPivot;
			mk('circle', 'rv-sel-pivot', { cx: pv.x, cy: pv.y, r: 8 * s, 'stroke-width': 1.5 * s });
			mk('circle', 'rv-sel-pivot-dot', { cx: pv.x, cy: pv.y, r: 2 * s });
		}
		_updateSelRect(e) {
			const o = this._svgEl.getBoundingClientRect();
			const b = this._boxStart;
			this._selRect.setAttribute('x', Math.min(b.x, e.clientX) - o.left);
			this._selRect.setAttribute('y', Math.min(b.y, e.clientY) - o.top);
			this._selRect.setAttribute('width', Math.abs(e.clientX - b.x));
			this._selRect.setAttribute('height', Math.abs(e.clientY - b.y));
		}
		_onMouseMove(e) {
			if (this._outlineDrag) {
				const { rg, key } = this._outlineDrag;
				const p = this._clientToScene(e.clientX, e.clientY);
				const idx = this._nearestBase(p.x, p.y);
				if (idx < 0 || !rg) return;
				const v = this._outlineLabels()[idx];
				if (v === rg[key]) return;
				rg[key] = v;
				this._clampOutlineRange(rg);
				this._renderSoon();
				return;
			}
			if (this._pivotDrag) {
				const pt = this._clientToScene(e.clientX, e.clientY);
				const { hinge, selPivot } = this._pivotDrag;
				if (hinge != null) {
					this._commitUndo();
					this._rna.hinges.set(hinge, { x: pt.x, y: pt.y });
				}
				if (selPivot) {
					this._selPivot = { x: pt.x, y: pt.y };
					this._pivotUser = true;
				}
				if (hinge != null) this._render();
				else this._refreshSelUI();
				return;
			}
			if (this._selRot) {
				this._commitUndo();
				const { idxs, px, py, startAngle, snapCoords, lcs } = this._selRot;
				const pt = this._clientToScene(e.clientX, e.clientY);
				let a = Math.atan2(pt.y - py, pt.x - px) - startAngle;
				if (e.shiftKey) a = Math.round(a / (Math.PI / 12)) * (Math.PI / 12); // 15 degree steps
				const ca = Math.cos(a),
					sa = Math.sin(a);
				const rot = (x, y) => ({
					x: px + (x - px) * ca - (y - py) * sa,
					y: py + (x - px) * sa + (y - py) * ca
				});
				snapCoords.forEach((c, k) => {
					const r = rot(c.x, c.y);
					this._rna.coords[idxs[k]].x = r.x;
					this._rna.coords[idxs[k]].y = r.y;
				});
				for (const h of lcs) {
					const r = rot(h.x, h.y);
					h.lc.x = r.x;
					h.lc.y = r.y;
				}
				this._render();
				return;
			}
			// Ctrl+drag that started on an unselected base: turn it into a box drag
			if (this._selClick && !this._stretchState) {
				if (Math.abs(e.clientX - this._selClick.x) + Math.abs(e.clientY - this._selClick.y) < 4) return;
				this._boxStart = { x: this._selClick.x, y: this._selClick.y, sub: e.altKey };
				this._selClick = null;
				this._updateSelRect(e);
				this._selRect.style.display = 'block';
				return;
			}
			if (this._boxStart) {
				this._updateSelRect(e);
				return;
			}
			if (this._stretchState) {
				this._commitUndo();
				const { idxs, start, snapCoords, lcs, pivot } = this._stretchState;
				const pt = this._clientToScene(e.clientX, e.clientY);
				const dx = pt.x - start.x,
					dy = pt.y - start.y;
				snapCoords.forEach((c, k) => {
					this._rna.coords[idxs[k]].x = c.x + dx;
					this._rna.coords[idxs[k]].y = c.y + dy;
				});
				for (const h of lcs) {
					h.lc.x = h.x + dx;
					h.lc.y = h.y + dy;
				}
				if (pivot) this._selPivot = { x: pivot.x + dx, y: pivot.y + dy };
				this._render();
				return;
			}
			if (this._outlineMode && this._outlinePick && !this._panStart && !this._rotState && !this._flipState) this._refreshOutlinePreview(e);
			if (this._flipState) {
				this._commitUndo();
				const {
					helix,
					snapCoords,
					innerSide,
					snapLCs
				} = this._flipState;
				const pt = this._clientToScene(e.clientX, e.clientY);
				const mouseSide = this._getBackboneSide(helix, snapCoords, pt.x, pt.y);
				const workCoords = snapCoords.map(c => ({
					...c
				}));
				const flipped = mouseSide !== 0 && mouseSide !== innerSide;
				if (flipped) this._flipInteriorAcrossBackbone(helix, workCoords);
				for (let i = 0; i < this._rna.n; i++) {
					this._rna.coords[i].x = workCoords[i].x;
					this._rna.coords[i].y = workCoords[i].y;
				}
				// Keep child-helix loopCenters in sync with the flip so subsequent
				// interior-loop rotation uses the correct pivot point.
				const {
					i: hi,
					j: hj
				} = helix;
				const ax = snapCoords[hi].x,
					ay = snapCoords[hi].y;
				const ddx = snapCoords[hj].x - ax,
					ddy = snapCoords[hj].y - ay;
				const len = Math.hypot(ddx, ddy) || 1;
				const ux = ddx / len,
					uy = ddy / len;
				this._rna.helices.forEach((h, idx) => {
					const snap = snapLCs[idx];
					if (flipped && h !== helix && h.i >= hi && h.j <= hj) {
						// Reflect this child's loopCenter across the backbone axis
						const px = snap.x - ax,
							py = snap.y - ay;
						const t = px * ux + py * uy;
						const perpX = px - t * ux,
							perpY = py - t * uy;
						h.loopCenter.x = ax + t * ux - perpX;
						h.loopCenter.y = ay + t * uy - perpY;
					} else {
						// Not flipped (or not a child), restore from snapshot
						h.loopCenter.x = snap.x;
						h.loopCenter.y = snap.y;
					}
				});
				this._renderSoon(); // One redraw per animation frame while dragging
				return;
			}
			if (this._rotState) {
				this._commitUndo();
				const pt = this._clientToScene(e.clientX, e.clientY);
				const {
					helix,
					cx,
					cy,
					startAngle,
					snapCoords,
					snapLCs
				} = this._rotState;
				const dragAngle = Math.atan2(pt.y - cy, pt.x - cx);
				const workCoords = snapCoords.map(c => ({
					...c
				}));
				// For NAView path-sliding bypass VARNA entirely: its minDelta snap
				// (0.25 rad) maps tiny rightward drags to a delta close to maxDelta (about 6.03), which
				// after sign-conversion becomes -0.25, so the helix moves backwards and
				// snaps. Use the raw signed drag angle instead.
				const {
					navPath
				} = this._rotState;
				let delta;
				if (this._rna._algo === 'naview' && navPath && navPath.total > 1e-9) {
					delta = dragAngle - startAngle;
					if (delta > Math.PI) delta -= 2 * Math.PI;
					if (delta < -Math.PI) delta += 2 * Math.PI;
				} else {
					// applyHelixRotation returns the actual delta applied (post-hysteresis)
					delta = applyHelixRotation(helix, dragAngle, startAngle, workCoords, this._rna.pairs, this._rna.n, cx, cy);
				}
				if (this._rna._algo === 'naview' && navPath && navPath.total > 1e-9) {
					const {
						pc,
						al,
						total,
						shi,
						shj
					} = navPath;
					const hi = helix.i,
						hj = helix.j;
					const nu = helix.nextUnpaired,
						pu = helix.prevUnpaired;
					const span = shj - shi;
					// delta is already raw-signed. Cap R to total/pi so short loops
					// (1 base) don't overshoot on the first tiny drag.
					const R = Math.min(Math.hypot(snapCoords[hi].x - cx, snapCoords[hi].y - cy) || 1, total / Math.PI);
					const nshi = Math.max(0, Math.min(shi + delta * R, total - span));
					const nshj = nshi + span;
					const interp = s => {
						for (let k = 0; k < al.length - 1; k++) {
							if (s <= al[k + 1] + 1e-9) {
								const seg = al[k + 1] - al[k];
								const t = seg < 1e-9 ? 0 : (s - al[k]) / seg;
								return {
									x: pc[k].x + t * (pc[k + 1].x - pc[k].x),
									y: pc[k].y + t * (pc[k + 1].y - pc[k].y)
								};
							}
						}
						return {
							...pc[pc.length - 1]
						};
					};
					const nHi = interp(nshi);
					workCoords[hi].x = nHi.x;
					workCoords[hi].y = nHi.y;
					const oHi = snapCoords[hi],
						oHj = snapCoords[hj];
					const oDx = oHj.x - oHi.x,
						oDy = oHj.y - oHi.y;
					// Rigid transform: rotation only, no scale, this prevents the helix
					// from compressing when the path chord shortens.
					const origLen = Math.hypot(oDx, oDy);
					const nHj_path = interp(nshj);
					const nDxP = nHj_path.x - nHi.x,
						nDyP = nHj_path.y - nHi.y;
					const pathLen = Math.hypot(nDxP, nDyP);
					let rC = 1,
						rS = 0;
					if (origLen > 1e-9 && pathLen > 1e-9) {
						rC = (nDxP * oDx + nDyP * oDy) / (origLen * pathLen);
						rS = (nDyP * oDx - nDxP * oDy) / (origLen * pathLen);
					}
					// Place hj at original chord length from nHi in the new direction
					workCoords[hj].x = nHi.x + rC * oDx - rS * oDy;
					workCoords[hj].y = nHi.y + rS * oDx + rC * oDy;
					const actualNHj = workCoords[hj];
					for (let k = hi + 1; k < hj; k++) {
						const dx = snapCoords[k].x - oHi.x,
							dy = snapCoords[k].y - oHi.y;
						workCoords[k].x = nHi.x + rC * dx - rS * dy;
						workCoords[k].y = nHi.y + rS * dx + rC * dy;
					}
					nu.forEach((idx, k) => {
						const p = interp((nu.length - k) / (nu.length + 1) * nshi);
						workCoords[idx].x = p.x;
						workCoords[idx].y = p.y;
					});
					// Redistribute pu via similarity transform anchored at actualNHj
					// (not the path-derived nHj) so pu path shape is preserved.
					const rfC = pc[pc.length - 1];
					const puODx = rfC.x - oHj.x,
						puODy = rfC.y - oHj.y;
					const puNDx = rfC.x - actualNHj.x,
						puNDy = rfC.y - actualNHj.y;
					const puOL2 = puODx * puODx + puODy * puODy;
					if (puOL2 > 1e-9) {
						const puRC = (puNDx * puODx + puNDy * puODy) / puOL2;
						const puRS = (puNDy * puODx - puNDx * puODy) / puOL2;
						pu.forEach(idx => {
							const dx = snapCoords[idx].x - oHj.x,
								dy = snapCoords[idx].y - oHj.y;
							workCoords[idx].x = actualNHj.x + puRC * dx - puRS * dy;
							workCoords[idx].y = actualNHj.y + puRS * dx + puRC * dy;
						});
					}
					this._rna.helices.forEach((h, idx) => {
						const snap = snapLCs[idx];
						if (h !== helix && h.i >= hi && h.j <= hj) {
							const dx = snap.x - oHi.x,
								dy = snap.y - oHi.y;
							h.loopCenter.x = nHi.x + rC * dx - rS * dy;
							h.loopCenter.y = nHi.y + rS * dx + rC * dy;
						} else {
							h.loopCenter.x = snap.x;
							h.loopCenter.y = snap.y;
						}
					});
				} else {
					this._rna.helices.forEach((h, idx) => {
						const snap = snapLCs[idx];
						if (h !== helix && h.i > helix.i && h.j < helix.j) {
							const r = rotatePoint(cx, cy, snap.x, snap.y, delta);
							h.loopCenter.x = r.x;
							h.loopCenter.y = r.y;
						} else {
							h.loopCenter.x = snap.x;
							h.loopCenter.y = snap.y;
						}
					});
				}
				for (let i = 0; i < this._rna.n; i++) {
					this._rna.coords[i].x = workCoords[i].x;
					this._rna.coords[i].y = workCoords[i].y;
				}
				this._renderSoon(); // One redraw per animation frame while dragging
				const r = parseFloat(this._rotCirc.getAttribute('r'));
				this._rotLine.setAttribute('x2', cx + r * Math.cos(dragAngle));
				this._rotLine.setAttribute('y2', cy + r * Math.sin(dragAngle));
				return;
			}
			if (this._panStart) {
				this._vx = e.clientX - this._panStart.x;
				this._vy = e.clientY - this._panStart.y;
				this._applyTransform();
			}
			if (this._tooltip.style.display !== 'none') this._positionTooltip(e.clientX, e.clientY);
		}
		_onMouseUp(e) {
			if (this._outlineDrag) {
				this._outlineDrag = null;
				this._canvas.classList.remove('grabbing');
				this._outlineChanged();
				return;
			}
			if (this._seqDrag) {
				this._seqDrag = null;
				this._commitUndo();
				return;
			}
			if (this._pivotDrag) {
				this._pivotDrag = null;
				this._pendingUndo = null;
				this._canvas.classList.remove('grabbing');
				return;
			}
			if (this._selClick) {
				const { idx, x, y } = this._selClick;
				this._selClick = null;
				if (Math.abs(e.clientX - x) + Math.abs(e.clientY - y) < 4) {
					this._stretchState = null;
					this._canvas.classList.remove('grabbing');
					this._beginUndo();
					if (this._sel.has(idx)) this._sel.delete(idx);
					else this._sel.add(idx);
					if (!this._pivotUser && this._selHinge == null) this._selPivot = null;
					this._commitUndo();
					this._render();
					return;
				}
			}
			if (this._boxStart) {
				this._beginUndo();
				const a = this._clientToScene(this._boxStart.x, this._boxStart.y),
					b = this._clientToScene(e.clientX, e.clientY);
				const [x0, x1] = [Math.min(a.x, b.x), Math.max(a.x, b.x)],
					[y0, y1] = [Math.min(a.y, b.y), Math.max(a.y, b.y)];
				this._rna.coords.forEach((c, i) => {
					if (c.x >= x0 && c.x <= x1 && c.y >= y0 && c.y <= y1 && !this._rna.baseDisplay?.[i]?.skip) {
						if (this._boxStart.sub) this._sel.delete(i);
						else this._sel.add(i);
					}
				});
				this._selHinge = null; // a fresh box selection starts from its own hinge again
				if (!this._pivotUser) this._selPivot = null;
				this._commitUndo();
				this._boxStart = null;
				this._selRect.style.display = 'none';
				this._render();
				return;
			}
			this._pendingUndo = null;
			const wasActive = !!(this._rotState || this._flipState || this._stretchState || this._selRot);
			this._selRot = null;
			this._stretchState = null;
			this._panStart = null;
			this._rotState = null;
			this._flipState = null;
			this._canvas.classList.remove('grabbing', 'rotating');
			this._rotRing.style.display = 'none';
			// Refit only when this edit is what pushed the structure out of view: when part of it
			// was already outside (the user panned or zoomed in), their view is left alone.
			if (wasActive && this._rna && this._autoRefit && !this._outsideAtStart && this._anyOutsideView()) this.fit();
		}
		// Multi-structure support
		// Compute a full rna layout object for one structure (without touching this._rna).
		_computeLayout(sequence, structure, values, colorMap, pairAnnotations = null, pairAnnotColorMap = null, helixAnnotations = null, baseDisplay = null, positionLabels = null, alnSeqs = null, alnStruct = null, alnLen = 0) {
			const {
				pairs,
				pseudoPairs
			} = parseDotBracket(structure);
			const result = this._layoutAlgo === 'naview' ? this._autoRotateLayout(drawRNANAView(pairs, sequence.length)) : this._layoutAlgo === 'radiate' ? drawRNARadiate(pairs, sequence.length, -1.0, true, true, !this._radNoMirror) : this._layoutAlgo === 'extradiate' ? drawRNAExtRadiate(pairs, sequence.length, -1.0, this._extMirror) : this._pickLayout(pairs, sequence.length);
			const _usedAlgo = this._layoutAlgo === 'auto' ? this._lastPickedAlgo : this._layoutAlgo;
			// If helixAnnotations are already resolved (have subHelices/pkPairs from loadHelixCov),
			// Skip re-resolution, they're in the final format already.
			const _alreadyResolved = helixAnnotations?.length && ('subHelices' in helixAnnotations[0] || 'pkPairs' in helixAnnotations[0]);
			const resolvedHelixAnnotations = helixAnnotations?.length ?
				(_alreadyResolved ? helixAnnotations : resolveHelixAnnotations(helixAnnotations, pairs, positionLabels)) :
				null;
			return {
				sequence,
				structure,
				coords: result.coords,
				centers: result.centers,
				pairs,
				pseudoPairs,
				n: sequence.length,
				values: values || null,
				colorMap,
				helices: buildHelixTree(pairs, sequence.length, result.centers),
				pairAnnotations: pairAnnotations || null,
				pairAnnotColorMap: pairAnnotColorMap || null,
				helixAnnotations: resolvedHelixAnnotations || null,
				isCovAnnot: !!(pairAnnotations?.length || resolvedHelixAnnotations?.length),
				baseDisplay: baseDisplay || null,
				positionLabels: positionLabels || null,
				alnSeqs: alnSeqs || null,
				alnStruct: alnStruct || null,
				alnLen: alnLen || 0,
				_algo: _usedAlgo,
				stretched: result.stretched || null,
			};
		}
		_initStructures(config) {
			this._cancelAnimation();
			// Save existing state so a failed load can restore it when structures are already loaded
			const prev = {
				rna: this._rna, structures: this._structures, layouts: this._structLayouts,
				idx: this._currentStructIdx, config: this._lastConfig, covTexts: this._lastCovTexts,
				algo: this._layoutAlgo,
			};
			this._lastCovTexts = [];
			this._lastConfig = config;
			this._errEl.style.display = 'none';
			this._legend.style.display = 'none';
			if (this._alnActive) this._exitAlnView();
			// Reset layout algorithm from new config.
			// If not explicitly specified, always go back to 'auto' so new structures
			// get their layout scored independently rather than inheriting the user's
			// previous manual toggle.
			if (_LAYOUT_ALGOS.includes(config.layout)) {
				this._layoutAlgo = config.layout;
			} else {
				this._layoutAlgo = 'auto';
			}
			this._syncLayoutBtn(this._layoutAlgo);
			// Helper: if structures already loaded, restore them and show a dialog, otherwise a fatal error
			const reportError = (msg) => {
				if (prev.rna) {
					this._rna = prev.rna;
					this._structures = prev.structures;
					this._structLayouts = prev.layouts;
					this._currentStructIdx = prev.idx;
					this._lastConfig = prev.config;
					this._lastCovTexts = prev.covTexts;
					this._layoutAlgo = prev.algo;
					this._syncLayoutBtn(this._layoutAlgo);
					this._updateLegendVisibility();
					this._showErrorDialog(msg);
				} else {
					this._showError(msg);
				}
			};
			const sharedValues = config.values || null;
			const sharedColorMap = normalizeColorMap(config);
			this._structures = config.structures; // Enriched after layout loop below
			this._structLayouts = [];
			this._currentStructIdx = Math.min(config._startIdx ?? 0, config.structures.length - 1);
			for (let idx = 0; idx < config.structures.length; idx++) {
				const s = config.structures[idx];
				const structure = s.structure;
				const label = s.label || `Structure ${idx + 1}`;
				if (!structure) {
					reportError(`${label}: structure string is missing.`);
					return;
				}
				// Per-structure sequence, change T to U.
				// Fall back to shared config.sequence only when it has the same length as the
				// structure, otherwise a wrong-length shared sequence causes a spurious error.
				const perSeq = normalizeSeq(s.sequence);
				const sharedSeq = normalizeSeq(config.sequence);
				const sequence = perSeq || (sharedSeq.length === structure.length ? sharedSeq : '');
				if (!sequence) {
					reportError(`${label}: sequence is missing.`);
					return;
				}
				if (structure.length !== sequence.length) {
					reportError(`${label}: structure length (${structure.length}) ≠ sequence length (${sequence.length}).`);
					return;
				}
				// Strict sequence validation when relaxedSequence is off
				if (!this._relaxedSequence) {
					const STRICT_RE = /^[ACGUTRYSWKMBDHVNacgutryswkmbdhvn]+$/;
					if (!STRICT_RE.test(sequence)) {
						reportError(`${label}:\nSequence contains invalid characters. Enable non-standard sequence alphabets under Settings > General.`);
						return;
					}
				}
				// Bracket balance check
				const balErr = checkBracketBalance(structure);
				if (balErr) {
					reportError(`${label}: ${balErr}`);
					return;
				}
				const values = s.values != null ? s.values : sharedValues;
				const colorMap = s.colorMap != null ? normalizeColorMap({
					colorMap: s.colorMap
				}) : sharedColorMap;
				const pAnnots = s.pairAnnotations || config.pairAnnotations || null;
				const pAnnotCM = normalizePairAnnotColorMap(s.pairAnnotColorMap || config.pairAnnotColorMap);
				const hAnnots = s.helixAnnotations || config.helixAnnotations || null;
				if (pAnnots) {
					const {
						pairs: sPairs
					} = parseDotBracket(structure);
					const err = this._validatePairAnnotationsWithMap(pAnnots, sPairs, sequence.length, pAnnotCM);
					if (err) {
						reportError(`${label}: ${err}`);
						return;
					}
				}
				// A structure with its own saved layout algorithm (a reload after the user toggled it)
				// is computed with that algorithm, the others follow the global setting
				const ownAlgo = _LAYOUT_ALGOS.includes(s.layout) ? s.layout : null;
				const globalAlgo = this._layoutAlgo;
				if (ownAlgo) this._layoutAlgo = ownAlgo;
				const _sl = this._computeLayout(sequence, structure, values, colorMap, pAnnots, pAnnotCM, hAnnots, s.baseDisplay || null, s.positionLabels || null, s.alnSeqs || null, s.alnStruct || null, s.alnLen || 0);
				this._layoutAlgo = globalAlgo;
				if (s.ssConsFeatures) _sl.ssConsFeatures = s.ssConsFeatures;
				if (s.ssConsPkPairs) _sl.ssConsPkPairs = s.ssConsPkPairs;
				if (s.ssEnds) _sl.ssEnds = s.ssEnds;
				if (s.pairCanonPct) _sl.pairCanonPct = s.pairCanonPct;
				if (s.pseudoCovAnnotations) _sl.pseudoCovAnnotations = s.pseudoCovAnnotations;
				if (s.pseudoHelixCovAnnotations) _sl.pseudoHelixCovAnnotations = s.pseudoHelixCovAnnotations;
				if (s.isCovAnnot) _sl.isCovAnnot = s.isCovAnnot;
				this._structLayouts.push(_sl);
			}
			// Ensure every stored structure carries .sequence so future append operations
			// can recover it even when the caller used a shared config.sequence.
			// Also mirror resolved annotations onto each structure record so that
			// _rebuildCurrentLayout always has the canonical unshifted data on s,
			// regardless of whether annotations came from the config or a file upload.
			this._structures = config.structures.map((s, i) => {
				const sl = this._structLayouts[i];
				return {
					...s,
					sequence: s.sequence || sl?.sequence || '',
					pairAnnotations: s.pairAnnotations || config.pairAnnotations || sl?.pairAnnotations || undefined,
					pairAnnotColorMap: s.pairAnnotColorMap || config.pairAnnotColorMap || sl?.pairAnnotColorMap || undefined,
					helixAnnotations: s.helixAnnotations || config.helixAnnotations || sl?.helixAnnotations || undefined,
					pseudoHelixCovAnnotations: s.pseudoHelixCovAnnotations || sl?.pseudoHelixCovAnnotations || undefined,
					pseudoCovAnnotations: s.pseudoCovAnnotations || sl?.pseudoCovAnnotations || undefined,
					isCovAnnot: s.isCovAnnot || sl?.isCovAnnot || undefined,
					ssConsFeatures: s.ssConsFeatures || sl?.ssConsFeatures || undefined,
					ssConsPkPairs: s.ssConsPkPairs || sl?.ssConsPkPairs || undefined,
					pairCanonPct: s.pairCanonPct || sl?.pairCanonPct || undefined,
					outlineDomains: s.outlineDomains || config.outlineDomains || undefined,
					pairProbabilities: s.baseDisplay ? undefined : this._normPairProbs(s.pairProbabilities ?? config.pairProbabilities),
					pairProbColorMap: (s.pairProbabilities ?? config.pairProbabilities) ? this._normProbColorMap(s.pairProbColorMap || config.pairProbColorMap) : undefined,
				};
			});
			// Outline domains given in the config get the same defaults and clamping as addOutlineDomain()
			for (const s of this._structures) {
				if (!Array.isArray(s.outlineDomains)) { delete s.outlineDomains; continue; }
				const doms = [];
				for (const d of s.outlineDomains) doms.push(this._normOutlineDomain(d, doms, s));
				s.outlineDomains = doms;
			}
			// Sequence weighting state (global) from the config, when given
			if (config.weighting != null) this._useWeighting = config.weighting !== false;
			this._buildStructSwitcher();
			this._rna = this._structLayouts[this._currentStructIdx];
			// The layout button follows the structure shown, not the last one computed
			this._syncLayoutBtn(this._rna._algo || this._layoutAlgo);
			// Show % canonical toggle for Stockholm structures, the mode starts from the showPercCanonical option
			this._covCanonMode = !!(config.showPercCanonical ?? this._constructorConfig?.showPercCanonical) && !!this._rna.pairCanonPct;
			if (this._chkCovCanon) {
				this._chkCovCanon.classList.toggle('rv--active', this._covCanonMode);
				this._chkCovCanon.style.display = this._rna.pairCanonPct ? '' : 'none';
			}
			// Auto-activate R3D toggle when SS_cons_ annotations are present,
			// unless disabled via constructor config or direct instance flag (e.g. headless --noR3d).
			if (this._rna?.baseDisplay && (
					(this._rna?.ssConsFeatures && Object.keys(this._rna.ssConsFeatures).length > 0) ||
					(this._rna?.ssConsPkPairs && Object.values(this._rna.ssConsPkPairs).some(p => p.length)) ||
					this._rna?.pseudoPairs?.length
				)) {
				if (this._constructorConfig?.showInsets !== false && this._showR3dInsets !== false) {
					this._showR3dInsets = true;
					this._showR3dLabels = true;
					if (this._chkR3dInsets) this._chkR3dInsets.classList.add('rv--active');
					if (this._chkR3dLabels) this._chkR3dLabels.classList.add('rv--active');
				}
			}
			// Indices / W / SS-ends state, status bar, legends, then draw (rebuilds when ends are shown)
			this._activateLayout(this._rna);
		}
		// Re-layout the current structure using trimmed or full (ss-ends) data
		// depending on this._showSsEnds. Called when the SS-ends toggle changes.
		_rebuildCurrentLayout() {
			const idx = this._currentStructIdx;
			const s = this._structures?.[idx];
			if (!s) return;
			const ends = s.ssEnds;
			const shift = (this._showSsEnds && ends?.trimS > 0) ? ends.trimS : 0;

			// Read from _base (the trimmed-index canonical), falling back to the layout itself
			// (when ssEnds is off, _base is not set and the layout is trimmed-index).
			const layout = this._structLayouts[idx];
			if (!layout) return;
			const src = layout._base || layout;

			// Sequence/structure: trimmed or full depending on toggle
			const sequence = this._showSsEnds && ends ? ends.fullSeq.join('') : s.sequence;
			const structure = this._showSsEnds && ends ? ends.fullStruct.join('') : s.structure;
			// s / ends always hold the active weighting variant (see _applyWeighting)
			const baseDisplay = this._showSsEnds && ends ? ends.fullBaseDisplay : s.baseDisplay || null;
			const positionLabels = this._showSsEnds && ends ? ends.fullPositionLabels : s.positionLabels || null;
			const pairCanonPct = this._showSsEnds && ends?.fullCanonPct ? ends.fullCanonPct : s.pairCanonPct || src.pairCanonPct || null;

			const _sl = this._computeLayout(
				sequence, structure,
				src.values || null,
				src.colorMap || null,
				shiftIdx(src.pairAnnotations || null, shift),
				this._origPairAnnotColorMap(src),
				shiftHelixAnnots(src.helixAnnotations || null, shift),
				baseDisplay, positionLabels,
				s.alnSeqs || null,
				s.alnStruct || null,
				s.alnLen || 0
			);
			// SS_cons_* features come from the file: the full view uses its own untrimmed mapping
			const fullView = this._showSsEnds && ends;
			_sl.ssConsFeatures = (fullView && ends.fullSsConsFeatures) || shiftFeatureMap(src.ssConsFeatures, shift) || undefined;
			_sl.ssConsPkPairs = (fullView && ends.fullSsConsPkPairs) || shiftFeatureMap(src.ssConsPkPairs, shift) || undefined;
			_sl.pseudoHelixCovAnnotations = shiftIdx(src.pseudoHelixCovAnnotations, shift) || undefined;
			_sl.pseudoCovAnnotations = shiftIdx(src.pseudoCovAnnotations, shift) || undefined;
			// Carry non-annotation data
			_sl.ssEnds = ends || undefined;
			_sl.isCovAnnot = src.isCovAnnot;
			_sl.covRawPairs = src.covRawPairs || layout.covRawPairs || undefined;
			_sl.pairCanonPct = pairCanonPct || undefined;
			// Keep the trimmed-index base (and the offset used) so later rebuilds and
			// _syncBaseAnnotations always work from stable unshifted data.
			_sl._base = src;
			_sl._shift = shift;
			this._structLayouts[idx] = _sl;
			this._rna = _sl;
			this._updateStatusBar();
			this._drawCurrent(true);
		}
		// Update index visibility to match the given structure layout.
		// Stockholm structures (with ssConsFeatures) hide indices, others restore them,
		// unless the caller explicitly set showIndices:false in the config.
		_applyStructIndices(rna, config) {
			const isStockholm = !!(rna?.baseDisplay);
			// switchToStructure already restored indices / SS-ends from the structure's saved state
			const restored = !!rna?._toggleState;
			if (restored) {
				// Keep restored values
			} else if (isStockholm) {
				this._showIndices = false;
				if (this._chkIndices) this._chkIndices.classList.remove('rv--active');
			} else {
				// Restore indices, but only if the user hasn't explicitly disabled them.
				// Check constructor config first (highest priority), then per-load config.
				const constructorSaysOff = this._constructorConfig?.showIndices === false;
				const loadSaysOff = (config ?? {}).showIndices === false;
				if (!constructorSaysOff && !loadSaysOff) {
					this._showIndices = true;
					if (this._chkIndices) this._chkIndices.classList.add('rv--active');
				}
			}
			// Reset ss-ends toggle to the config default when switching structures
			if (restored) {
				if (!rna?.ssEnds) this._showSsEnds = false;
			} else if (rna?.ssEnds) {
				this._showSsEnds = this._constructorConfig?.showSsEnds === true;
				if (this._chkSsEnds) this._chkSsEnds.classList.toggle('rv--active', this._showSsEnds);
			} else {
				this._showSsEnds = false;
				if (this._chkSsEnds) this._chkSsEnds.classList.remove('rv--active');
			}
			// Show W button only for Stockholm structures with sequence weighting available.
			// The W state is global: apply it to the structure being shown (data only, the
			// caller renders and re-applies canonical-pair colouring afterwards).
			if (this._chkWeight) {
				const idx = this._currentStructIdx >= 0 ? this._currentStructIdx : 0;
				const s = this._structures?.[idx];
				const hasWeighting = !!(s?._rVar);
				this._chkWeight.style.display = hasWeighting ? '' : 'none';
				this._chkWeight.classList.toggle('rv--active', this._useWeighting);
				if (hasWeighting) {
					this._updateWeightTitle();
					this._applyWeighting(false);
				}
			}
		}

		// Hover text of the W button: the current state (on: GSC or PB weights over all sequences,
		// off: unweighted frequencies).
		_updateWeightTitle() {
			const s = this._structures?.[this._currentStructIdx >= 0 ? this._currentStructIdx : 0];
			if (!this._chkWeight || !s?._rVar) return;
			const how = this._useWeighting ? (s.weighting === 'PB' ? 'position-based (PB)' : 'GSC') : 'unweighted frequencies';
			this._chkWeight.title = `Sequence weighting ${this._useWeighting ? 'on' : 'off'} (${how})`;
		}

		// Switch the current Stockholm structure between its weighted (R2R GSC/PB) and unweighted
		// display variants. Both variants share the same columns, so only letters, colours, hover
		// percentages and % canonical pairs change, the layout itself is untouched.
		// The active variant is written into the structure record (s, s.ssEnds) so every later
		// rebuild (_rebuildCurrentLayout, SS-ends toggle) picks it up automatically.
		_applyWeighting(render = true) {
			const idx = this._currentStructIdx;
			const s = this._structures?.[idx];
			if (!s?._rVar) return;
			const v = this._useWeighting ? s._wVar : s._rVar;
			s.sequence = v.sequence;
			s.baseDisplay = v.baseDisplay;
			s.pairCanonPct = v.pairCanonPct;
			const ends = s.ssEnds;
			if (ends?._rVar) {
				const ev = this._useWeighting ? ends._wVar : ends._rVar;
				ends.fullSeq = ev.fullSeq;
				ends.fullBaseDisplay = ev.fullBaseDisplay;
				ends.fullCanonPct = ev.fullCanonPct;
			}
			const layout = this._structLayouts?.[idx];
			if (!layout) return;
			// The live layout is either the trimmed one or the full (SS-ends) one
			const isFull = !!(ends && layout.sequence?.length === ends.fullStruct.length);
			layout.sequence = isFull ? ends.fullSeq.join('') : s.sequence;
			layout.baseDisplay = isFull ? ends.fullBaseDisplay : s.baseDisplay;
			layout.pairCanonPct = isFull ? ends.fullCanonPct : s.pairCanonPct;
			if (layout._base) {
				layout._base.sequence = s.sequence;
				layout._base.baseDisplay = s.baseDisplay;
				layout._base.pairCanonPct = s.pairCanonPct;
			}
			// Canonical-pair colours depend on pairCanonPct: drop the cached colouring
			this._clearCanonState(layout);
			if (!render || this._alnActive) return;
			if (this._covCanonMode && layout.pairCanonPct) this._applyCovCanonColoring(); // Renders
			else this._render();
		}
		_readFileText(f) {
			return new Promise((res, rej) => {
				const r = new FileReader();
				r.onload = () => res(r.result);
				r.onerror = () => rej(r.error);
				r.readAsText(f);
			});
		}
		// A vertical toolbar that would wrap into a second column switches to compact spacing
		// (smaller padding and gaps) so every button stays in one column
		_fitToolbar() {
			const tb = this._root?.querySelector('.rv-toolbar');
			if (!tb || !/rv--toolbar-(left|right)/.test(this._root.className)) { tb?.classList.remove('rv--compact'); return; }
			tb.classList.remove('rv--compact');
			const needed = [...tb.children].filter(el => getComputedStyle(el).display !== 'none')
				.reduce((h, el) => h + el.getBoundingClientRect().height, 0);
			const gaps = (tb.children.length - 1) * 4 + 16;
			if (needed + gaps > tb.clientHeight) tb.classList.add('rv--compact');
		}
		_scaleOverlays() {
			const canvasW = this._canvas?.clientWidth || 800;
			const canvasH = this._canvas?.clientHeight || 600;

			// Scale inset panels
			const container = this._pkPanelsEl;
			if (container && container.style.display !== 'none') {
				container.style.transform = '';
				container.style.width = '';
				container.style.height = '';
				const w = container.scrollWidth || container.offsetWidth;
				const h = container.scrollHeight || container.offsetHeight;
				if (w && h) {
					const s = Math.min(1, (canvasW * 0.5) / w, ((canvasH - 52) * 0.9) / h);
					container.style.transformOrigin = 'top left';
					container.style.transform = s < 1 ? `scale(${s.toFixed(4)})` : '';
					container.style.width = (w * s) + 'px';
					container.style.height = (h * s) + 'px';
				}
			}

			// Scale each overlay legend
			const scaleEl = (el, originX, originY, maxWFrac, maxHFrac) => {
				if (!el) return;
				const visible = el.style.display === 'block' || el.classList.contains('rv-visible');
				if (!visible) { el.style.transform = ''; return; }
				el.style.transform = '';
				const w = el.scrollWidth || el.offsetWidth;
				const h = el.scrollHeight || el.offsetHeight;
				if (!w || !h) return;
				const s = Math.min(1, (canvasW * maxWFrac) / w, (canvasH * maxHFrac) / h);
				el.style.transformOrigin = `${originX} ${originY}`;
				el.style.transform = s < 1 ? `scale(${s.toFixed(4)})` : '';
			};
			scaleEl(this._palLegend,  'right', 'top',    0.4, 0.4);
			scaleEl(this._probLegend, 'left',  'bottom', 0.4, 0.4);
			scaleEl(this._outlineLegend, 'right', 'top', 0.4, 0.6);
			scaleEl(this._legend,     'right', 'bottom', 0.4, 0.4);
			scaleEl(this._alnLegend,  'right', 'bottom', 0.8, 0.3);
		}
		// Move the structure at index `from` to index `to` in the switcher (0-based), keeping the
		// shown structure, its covariation data and the config used by Reset layout in step.
		moveStructure(from, to) {
			const n = this._structures?.length || 0;
			from = Math.trunc(from); to = Math.trunc(to);
			if (!(from >= 0 && from < n && to >= 0 && to < n) || from === to) return;
			const order = Array.from({ length: n }, (_, i) => i);
			order.splice(to, 0, order.splice(from, 1)[0]); // order[newIdx] = oldIdx
			const permute = arr => order.map(i => arr[i]);
			const newIdx = old => order.indexOf(old);
			this._structures = permute(this._structures);
			this._structLayouts = permute(this._structLayouts);
			if (this._lastConfig?.structures?.length === n) this._lastConfig.structures = permute(this._lastConfig.structures);
			this._lastCovTexts = (this._lastCovTexts || []).map(c => ({ ...c, idx: newIdx(c.idx) }));
			this._currentStructIdx = newIdx(this._currentStructIdx);
			if (this._lastConfig) this._lastConfig._startIdx = this._currentStructIdx;
			this._buildStructSwitcher();
		}
		// Current order of the structures, as labels
		getStructureOrder() { return (this._structures || []).map((s, i) => s.label || `Structure ${i + 1}`); }
		_buildStructSwitcher() {
			this._structBar.innerHTML = '';
			if (this._structures.length <= 1) {
				this._structWrap?.classList.remove('rv-visible');
				return;
			}
			this._structWrap?.classList.add('rv-visible');
			this._structures.forEach((s, idx) => {
				const pill = document.createElement('button');
				pill.className = 'rv-struct-pill' + (idx === this._currentStructIdx ? ' rv--active' : '');
				pill.textContent = s.label || `Structure ${idx + 1}`;
				pill.title = 'Drag to reorder';
				pill.addEventListener('click', () => this.switchToStructure(idx));
				// Drag and drop to rearrange the tabs (native HTML5 drag, clicks keep working)
				pill.draggable = true;
				const dropSide = e => (e.clientX < pill.getBoundingClientRect().left + pill.offsetWidth / 2) ? 'before' : 'after';
				const clearMarks = () => this._structBar.querySelectorAll('.rv--drop-before,.rv--drop-after').forEach(p => p.classList.remove('rv--drop-before', 'rv--drop-after'));
				pill.addEventListener('dragstart', e => {
					this._dragStructIdx = idx;
					pill.classList.add('rv--dragging');
					e.dataTransfer.effectAllowed = 'move';
					try { e.dataTransfer.setData('text/plain', String(idx)); } catch (_) { /* older engines */ }
				});
				pill.addEventListener('dragend', () => {
					this._dragStructIdx = null;
					pill.classList.remove('rv--dragging');
					clearMarks();
				});
				pill.addEventListener('dragover', e => {
					if (this._dragStructIdx == null || this._dragStructIdx === idx) return;
					e.preventDefault();
					e.dataTransfer.dropEffect = 'move';
					const side = dropSide(e);
					clearMarks();
					pill.classList.add(side === 'before' ? 'rv--drop-before' : 'rv--drop-after');
				});
				pill.addEventListener('dragleave', () => pill.classList.remove('rv--drop-before', 'rv--drop-after'));
				pill.addEventListener('drop', e => {
					if (this._dragStructIdx == null || this._dragStructIdx === idx) return;
					e.preventDefault();
					const from = this._dragStructIdx;
					let to = idx + (dropSide(e) === 'before' ? 0 : 1);
					if (from < to) to--;
					this._dragStructIdx = null;
					clearMarks();
					this.moveStructure(from, to);
				});
				this._structBar.appendChild(pill);
			});
			// Wire scroll arrows, update state after each scroll and on build
			const updateArrows = () => {
				if (!this._structArrowL) return;
				const bar = this._structBar;
				this._structArrowL.disabled = bar.scrollLeft <= 0;
				this._structArrowR.disabled = bar.scrollLeft >= bar.scrollWidth - bar.clientWidth - 1;
			};
			if (this._structArrowL) {
				this._structArrowL.onclick = () => {
					this._structBar.scrollBy({
						left: -120,
						behavior: 'smooth'
					});
					setTimeout(updateArrows, 320);
				};
			}
			if (this._structArrowR) {
				this._structArrowR.onclick = () => {
					this._structBar.scrollBy({
						left: 120,
						behavior: 'smooth'
					});
					setTimeout(updateArrows, 320);
				};
			}
			this._structBar.onscroll = updateArrows; // Property, not addEventListener: rebuilt on every load
			// Initial state after layout (scrollWidth not reliable until rendered)
			requestAnimationFrame(() => {
				// Scroll the active pill into view inside the bar
				const active = this._structBar.querySelector('.rv-struct-pill.rv--active');
				if (active) {
					const bar = this._structBar;
					const pl = active.offsetLeft,
						pw = active.offsetWidth;
					if (pl + pw > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = pl + pw - bar.clientWidth + 8;
					else if (pl < bar.scrollLeft) bar.scrollLeft = Math.max(0, pl - 8);
				}
				updateArrows();
			});
		}
		_updateStatusBar() {
			if (!this._rna) return;
			const {
				pairs,
				pseudoPairs,
				n,
				sequence,
				baseDisplay
			} = this._rna;
			const pk = pseudoPairs.length;
			if (this._sbSeq) this._sbSeq.textContent = `${n} bases`;
			this._updateOverlapStatus();
			if (baseDisplay) {
				// Stockholm alignment, just show base-pairs and pseudoknots
				const bp = pairs.reduce((s, p, i) => s + (p > i ? 1 : 0), 0);
				if (this._sbPairs) this._sbPairs.textContent = `${bp} base-pair${bp !== 1 ? 's' : ''}${pk ? ` · ${pk} pseudoknot` : ''}`;
			} else {
				// Standard structure, canonical / non-canonical breakdown
				let canonical = 0,
					nonCanon = 0;
				for (let i = 0; i < n; i++) {
					if (pairs[i] > i) {
						const b1 = normalizeSeq(sequence[i] || '');
						const b2 = normalizeSeq(sequence[pairs[i]] || '');
						const c = (b1 === 'G' && b2 === 'C') || (b1 === 'C' && b2 === 'G') || (b1 === 'A' && b2 === 'U') || (b1 === 'U' && b2 === 'A') || (b1 === 'G' && b2 === 'U') || (b1 === 'U' && b2 === 'G');
						if (c) canonical++;
						else nonCanon++;
					}
				}
				if (this._sbPairs) this._sbPairs.textContent = `${canonical} canonical${nonCanon ? ` · ${nonCanon} non-canonical` : ''}${pk ? ` · ${pk} pseudoknot` : ''} pair${canonical + nonCanon + pk !== 1 ? 's' : ''}`;
			}
		}
		// Switch to a structure by index or label, with animated transition
		switchToStructure(idxOrLabel) {
			this._sel.clear();
			if (!this._structLayouts.length) return;
			// Ignore new requests while an animation is running, prevents corrupted frames
			if (this._isAnimating) return;
			const idx = typeof idxOrLabel === 'number' ? idxOrLabel : this._structures.findIndex(s => s.label === idxOrLabel);
			if (idx < 0 || idx >= this._structLayouts.length || idx === this._currentStructIdx) return;
			// Update pill states immediately so the user gets feedback
			this._root.querySelectorAll('.rv-struct-pill').forEach((p, i) => {
				p.classList.toggle('rv--active', i === idx);
				if (i === idx) p.scrollIntoView({
					behavior: 'smooth',
					block: 'nearest',
					inline: 'nearest'
				});
			});
			const srcRna = this._structLayouts[this._currentStructIdx];
			const tgtRna = this._structLayouts[idx];

			// Save current toggle state onto the source layout so it's restored when switching back
			const T = _STRUCT_TOGGLES;
			srcRna._toggleState = { covCanonMode: this._covCanonMode, layoutAlgo: srcRna._algo || this._layoutAlgo };
			for (const [flag] of T) srcRna._toggleState[flag] = this[flag];
			// Clear transient canon state from the source, it will be rebuilt on switch-back
			this._clearCanonState(srcRna);
			// Restore toggle state from the target layout (if previously saved)
			if (tgtRna._toggleState) {
				const st = tgtRna._toggleState;
				for (const [flag, btn] of T) {
					this[flag] = st[flag];
					if (this[btn]) this[btn].classList.toggle('rv--active', !!this[flag]);
				}
				this._covCanonMode = st.covCanonMode ?? false;
				if (st.layoutAlgo) { this._layoutAlgo = st.layoutAlgo; this._syncLayoutBtn(this._layoutAlgo); }
			} else {
				// No saved toggle state, restore layout algo from what was used to build this layout
				if (tgtRna._algo) { this._layoutAlgo = tgtRna._algo; this._syncLayoutBtn(this._layoutAlgo); }
				// Reset covCanonMode for the new structure
				this._covCanonMode = false;
			}
			// Update canon toggle button visibility and state
			if (this._chkCovCanon) {
				this._chkCovCanon.style.display = tgtRna.pairCanonPct ? '' : 'none';
				this._chkCovCanon.classList.toggle('rv--active', this._covCanonMode);
			}

			this._currentStructIdx = idx;
			// Animate only when both structures share the same sequence, different
			// sequences mean different lengths / base identities which would corrupt
			// the transition frame interpolation.
			this._outlinePick = null;
			if (srcRna.sequence === tgtRna.sequence && this._transitionDuration > 0 && !srcRna.baseDisplay && !tgtRna.baseDisplay && !this._outlineMode) {
				this._animateTransition(srcRna, tgtRna);
			} else {
				this._activateLayout(tgtRna);
			}
		}
		// Stop a running structure-transition animation. finish=true jumps to its end state.
		_cancelAnimation(finish = false) {
			if (!this._isAnimating) return;
			cancelAnimationFrame(this._animFrame);
			this._animFrame = null;
			this._isAnimating = false;
			this._structBar?.classList.remove('rv--animating');
			const tgt = this._structLayouts?.[this._currentStructIdx];
			if (finish && tgt) this._activateLayout(tgt, { fit: false });
		}
		_animateTransition(srcRna, tgtRna) {
			const n = srcRna.n;
			const duration = this._transitionDuration;
			// Classify pairs
			const key = (i, j) => `${Math.min(i,j)}_${Math.max(i,j)}`;
			const srcMap = new Map(),
				tgtMap = new Map();
			for (let i = 0; i < n; i++) {
				if (srcRna.pairs[i] > i) srcMap.set(key(i, srcRna.pairs[i]), {
					i,
					j: srcRna.pairs[i]
				});
				if (tgtRna.pairs[i] > i) tgtMap.set(key(i, tgtRna.pairs[i]), {
					i,
					j: tgtRna.pairs[i]
				});
			}
			const lostPairs = [...srcMap.entries()].filter(([k]) => !tgtMap.has(k)).map(([, v]) => v);
			const gainedPairs = [...tgtMap.entries()].filter(([k]) => !srcMap.has(k)).map(([, v]) => v);
			const commonPairs = [...tgtMap.entries()].filter(([k]) => srcMap.has(k)).map(([, v]) => v);
			// Snapshot source positions (may include user rotations)
			const srcCoords = srcRna.coords.map(c => ({
				...c
			}));
			const tgtCoords = tgtRna.coords;
			const ease = t => t * t * (3 - 2 * t); // Smoothstep
			this._isAnimating = true;
			this._structBar?.classList.add('rv--animating');
			const t0 = performance.now();
			const frame = now => {
				const raw = Math.min((now - t0) / duration, 1);
				const et = ease(raw);
				const interp = srcCoords.map((s, i) => ({
					x: s.x + (tgtCoords[i].x - s.x) * et,
					y: s.y + (tgtCoords[i].y - s.y) * et,
				}));
				this._renderTransitionFrame(interp, srcRna.sequence, lostPairs, gainedPairs, commonPairs, tgtRna.pseudoPairs, 1 - et, et, tgtRna.values, tgtRna.colorMap, tgtRna.pairAnnotations, tgtRna.pairAnnotColorMap);
				if (raw < 1) {
					this._animFrame = requestAnimationFrame(frame);
				} else {
					this._isAnimating = false;
					this._structBar?.classList.remove('rv--animating');
					this._activateLayout(tgtRna);
				}
			};
			this._animFrame = requestAnimationFrame(frame);
		}
		_renderTransitionFrame(coords, sequence, lostPairs, gainedPairs, commonPairs, pseudoPairs, fadeOut, fadeIn, values, colorMap, pairAnnotations = null, pairAnnotColorMap = null) {
			this._scene.innerHTML = '';
			const n = coords.length;
			const g_helix = document.createElementNS(NS, 'g'); // Helix cov boxes
			const g_annot = document.createElementNS(NS, 'g'); // Annotation boxes
			const g_bb = document.createElementNS(NS, 'g');
			const g_bp = document.createElementNS(NS, 'g');
			const g_base = document.createElementNS(NS, 'g');
			const g_pk = document.createElementNS(NS, 'g');
			const g_pk_top = document.createElementNS(NS, 'g');
			this._scene.append(g_bb, g_bp, g_helix, g_annot, g_base, g_pk, g_pk_top);
			const pkEndpts = new Set(pseudoPairs.flatMap(ps => [ps.i, ps.j]));
			const _animBaseR = parseFloat(getComputedStyle(this._root).getPropertyValue('--rv-base-radius')) || BASE_R;
			this._renderHelixAnnotations(g_helix, coords, n, _animBaseR);
			const dotR = this._gvn('--rv-noncanon-dot-r', 4.5);
			const BP_OFFSET = 2.8;
			// Backbone, skip segments adjacent to skipped alignment positions
			for (let i = 0; i < n - 1; i++) {
				const bd = this._rna?.baseDisplay;
				if (bd?.[i]?.skip || bd?.[i + 1]?.skip) continue;
				if (this._rna?.stretched?.has(i)) { this._drawStretched(g_bb, coords, i, n, _animBaseR); continue; }
				const l = document.createElementNS(NS, 'line');
				l.setAttribute('class', 'rv-backbone');
				l.setAttribute('x1', coords[i].x);
				l.setAttribute('y1', coords[i].y);
				l.setAttribute('x2', coords[i + 1].x);
				l.setAttribute('y2', coords[i + 1].y);
				g_bb.appendChild(l);
			}
			// Theme colors for animation
			const cs = getComputedStyle(this._root);
			const baseR = parseFloat(cs.getPropertyValue('--rv-base-radius')) || BASE_R;
			const bgColor = cs.getPropertyValue('--rv-bg').trim() || '#ffffff';
			const pairColor = cs.getPropertyValue('--rv-pair-break').trim ? cs.getPropertyValue('--rv-basepair').trim() || '#000' : '#000';
			const breakColor = cs.getPropertyValue('--rv-pair-break').trim ? cs.getPropertyValue('--rv-pair-break').trim() || '#bc1717' : '#bc1717';
			const formColor = cs.getPropertyValue('--rv-pair-form').trim() || '#21a325';
			const bpWidth = parseFloat(cs.getPropertyValue('--rv-basepair-width')) || 2.2;
			// Helper, draw a styled bond (GC=double, GU=dot, AU=single)
			const drawBond = (i, j, color, opacity) => {
				if (opacity < 0.01) return;
				const x1 = coords[i].x,
					y1 = coords[i].y;
				const x2 = coords[j].x,
					y2 = coords[j].y;
				const b1 = normalizeSeq(sequence[i] || '');
				const b2 = normalizeSeq(sequence[j] || '');
				const pair = [b1, b2].sort().join('');
				const css = `stroke:${color};stroke-width:${bpWidth};fill:none;stroke-linecap:round;opacity:${opacity}`;
				const mkL = (x1, y1, x2, y2) => {
					const l = this._mkSvgLine(x1, y1, x2, y2);
					l.style.cssText = css;
					g_bp.appendChild(l);
				};
				if (pair === 'CG') {
					const dx = x2 - x1,
						dy = y2 - y1,
						len = Math.hypot(dx, dy) || 1;
					const nx = -dy / len * BP_OFFSET,
						ny = dx / len * BP_OFFSET;
					mkL(x1 + nx, y1 + ny, x2 + nx, y2 + ny);
					mkL(x1 - nx, y1 - ny, x2 - nx, y2 - ny);
				} else if (pair === 'GU') {
					mkL(x1, y1, x2, y2);
					const mx = (x1 + x2) / 2,
						my = (y1 + y2) / 2;
					const dot = document.createElementNS(NS, 'circle');
					dot.setAttribute('cx', mx);
					dot.setAttribute('cy', my);
					dot.setAttribute('r', dotR);
					dot.style.cssText = `fill:${color};stroke:none;opacity:${opacity}`;
					g_bp.appendChild(dot);
				} else if (pair === 'AU' || pair === 'UA') {
					mkL(x1, y1, x2, y2);
				} else if (this._relaxedSequence) {
					// Non-standard bases, single line
					mkL(x1, y1, x2, y2);
				} else {
					// Non-canonical, dot only
					const mx = (x1 + x2) / 2,
						my = (y1 + y2) / 2;
					const ndot = document.createElementNS(NS, 'circle');
					ndot.setAttribute('cx', mx);
					ndot.setAttribute('cy', my);
					ndot.setAttribute('r', dotR);
					ndot.style.cssText = `fill:${color};stroke:none;opacity:${opacity}`;
					g_bp.appendChild(ndot);
				}
			};
			// Simple helper for lost/gained (always single line)
			const drawPair = (i, j, color, opacity) => {
				if (opacity < 0.01) return;
				const l = document.createElementNS(NS, 'line');
				l.setAttribute('x1', coords[i].x);
				l.setAttribute('y1', coords[i].y);
				l.setAttribute('x2', coords[j].x);
				l.setAttribute('y2', coords[j].y);
				l.style.cssText = `stroke:${color};stroke-width:${bpWidth};fill:none;stroke-linecap:round;opacity:${opacity}`;
				g_bp.appendChild(l);
			};
			// Common pairs, retain proper GC/GU bond style
			for (const {
					i,
					j
				}
				of commonPairs) drawBond(i, j, pairColor, 1);
			// Lost pairs, breaking color, fading to transparent
			for (const {
					i,
					j
				}
				of lostPairs) drawPair(i, j, breakColor, fadeOut);
			// Gained pairs, forming color, fading in
			for (const {
					i,
					j
				}
				of gainedPairs) drawPair(i, j, formColor, fadeIn);
			// Pseudoknot pairs (target) fading in, on top of bases
			if (this._showPseudoknots !== false) {
				this._drawPkArcs(g_pk, coords, pseudoPairs, cs);
			}
			// Pair annotation boxes (fade with target structure)
			if (this._showPairAnnotations && pairAnnotations?.length) {
				// Build a minimal pairs array from commonPairs + gainedPairs for the target
				const tgtPairs = new Int32Array(n).fill(-1);
				for (const {
						i,
						j
					}
					of [...commonPairs, ...gainedPairs]) {
					tgtPairs[i] = j;
					tgtPairs[j] = i;
				}
				this._renderPairAnnotations(g_annot, coords, tgtPairs, pairAnnotations, pairAnnotColorMap, baseR, fadeIn);
			}
			// Bases
			for (let i = 0; i < n; i++) {
				const bd = this._rna?.baseDisplay?.[i];
				const fillColor = this._nucFill(i) || ((this._showColors && values) ? valueToColor(values[i], colorMap) : null);
				if (bd?.skip && !fillColor) {
					// Skip invisible positions, still render index label below if needed
				} else {
					const circ = document.createElementNS(NS, 'circle');
					circ.setAttribute('class', 'rv-base-circle');
					circ.setAttribute('cx', coords[i].x);
					circ.setAttribute('cy', coords[i].y);
					circ.setAttribute('r', baseR);
					const lbl = document.createElementNS(NS, 'text');
					lbl.setAttribute('class', 'rv-base-label');
					lbl.setAttribute('x', coords[i].x);
					lbl.setAttribute('y', coords[i].y);
					if (fillColor) {
						circ.style.fill = fillColor;
						circ.style.stroke = 'rgba(0,0,0,0.18)';
						lbl.textContent = bd?.letter ?? (sequence[i] || '?');
						lbl.style.fill = getContrastTextColor(fillColor);
					} else if (bd) {
						if (bd.letter !== null) {
							circ.setAttribute('r', baseR * 1.5);
							circ.style.fill = bgColor;
							circ.style.stroke = 'none';
							lbl.textContent = bd.letter;
							lbl.style.fill = bd.textColor;
							lbl.style.fontSize = (baseR * 3) + 'px';
							lbl.style.fontWeight = 'bold';
						} else {
							circ.style.fill = bd.fillColor;
							circ.style.stroke = bd.strokeColor || '#111111';
							lbl.textContent = '';
						}
					} else {
						lbl.textContent = sequence[i] || '?';
						if (fillColor) lbl.style.fill = getContrastTextColor(fillColor);
					}
					(pkEndpts.has(i) ? g_pk_top : g_base).append(circ, lbl);
				}
			}
		}
		// refresh=true when the user leaves the view: apply toggles changed while it was open
		_exitAlnView(refresh = false) {
			this._alnActive = false;
			if (this._alnViewEl) {
				this._alnViewEl.classList.remove('rv--active');
				this._alnViewEl.innerHTML = '';
			}
			this._root.classList.remove('rv--aln-mode');
			if (this._svgEl) this._svgEl.style.display = '';
			if (this._structWrap) this._structWrap.style.display = '';
			if (this._pkPanelsEl && this._pkPanelsEl.children.length) {
				this._pkPanelsEl.style.display = 'flex';
			}
			if (this._alnBtn) {
				this._alnBtn.classList.remove('rv--active');
				this._alnBtn.innerHTML = ICON_ALN + '<span class="rv-btn-label">Alignment view</span>';
			}
			this._updateOutlineBar();
			this._updateOutlineLegend();
			if (this._rna?.values && this._showColors) this._legend.style.display = 'block';
			if (this._rna?.pairAnnotColorMap && this._rna?.isCovAnnot && this._showPairAnnotations) this._palLegend.style.display = 'block';
			if (this._alnLegend && this._rna?.baseDisplay) this._alnLegend.classList.add('rv-visible');
			if (refresh) this._refreshView({ fit: false });
		}
		_toggleAlnView() {
			if (!this._rna?.alnSeqs) return;
			this._alnActive = !this._alnActive;
			if (this._alnActive) {
				this._svgEl.style.display = 'none';
				if (this._structWrap) this._structWrap.style.display = 'none';
				if (this._pkPanelsEl) this._pkPanelsEl.style.display = 'none';
				this._root.classList.add('rv--aln-mode');
				this._legend.style.display = 'none';
				this._palLegend.style.display = 'none';
				if (this._alnLegend) this._alnLegend.classList.remove('rv-visible');
				this._outlinePick = null;
				this._updateOutlineBar();
				this._updateOutlineLegend();
				this._alnViewEl.classList.add('rv--active');
				if (this._alnBtn) {
					this._alnBtn.classList.add('rv--active');
					this._alnBtn.innerHTML = ICON_ALN + '<span class="rv-btn-label">Structure</span>';
				}
				this._buildAlnView();
			} else {
				this._exitAlnView(true);
			}
		}
		_buildAlnView() {
			if (!this._alnViewEl || !this._rna?.alnSeqs) return;
			const {
				alnSeqs,
				alnStruct,
				alnLen,
				positionLabels,
				helices,
				pairs,
				n
			} = this._rna;
			const pseudoPairs = this._rna.pseudoPairs || [];
			// Rendered index to helix colour
			const nHelices = helices?.length || 0;
			const posColor = new Array(n).fill(null);
			if (helices) {
				helices.forEach((h, idx) => {
					const hue = Math.round(idx * 360 / Math.max(nHelices, 1)) % 360;
					const col = `hsl(${hue},55%,72%)`;
					let ii = h.i,
						jj = h.j;
					while (ii <= jj && pairs[ii] === jj) {
						posColor[ii] = col;
						posColor[jj] = col;
						ii++;
						jj--;
					}
				});
			}
			if (pseudoPairs.length) {
				const sorted = [...pseudoPairs].sort((a, b) => a.i - b.i);
				const pkStems = [];
				let stem = [sorted[0]];
				for (let k = 1; k < sorted.length; k++) {
					const p = sorted[k - 1],
						c = sorted[k];
					if (c.i === p.i + 1 && c.j === p.j - 1) stem.push(c);
					else {
						pkStems.push(stem);
						stem = [c];
					}
				}
				pkStems.push(stem);
				const total = nHelices + pkStems.length;
				pkStems.forEach((st, idx) => {
					const hue = Math.round((nHelices + idx) * 360 / Math.max(total, 1)) % 360;
					const col = `hsl(${hue},70%,62%)`;
					for (const {
							i,
							j
						}
						of st) {
						posColor[i] = col;
						posColor[j] = col;
					}
				});
			}
			// Original alignment column (0-based) to colour
			const colColor = new Array(alnLen).fill(null);
			if (positionLabels) positionLabels.forEach((origCol1, ri) => {
				colColor[origCol1 - 1] = posColor[ri];
			});
			// Number-row characters
			const numRow = new Array(alnLen).fill('\u00a0');
			for (let col = 0; col < alnLen; col++) {
				if ((col + 1) % 10 === 0) {
					const s = String(col + 1);
					for (let k = 0; k < s.length; k++) {
						const c = col - (s.length - 1) + k;
						if (c >= 0 && c < alnLen) numRow[c] = s[k];
					}
				}
			}
			const validSeqs = alnSeqs.filter(({
				name,
				seq
			}) => !name.startsWith('#') && seq && /[A-Za-z]/.test(seq));
			const esc = escHtml;
			const muted = 'var(--rv-muted,#656d76)';
			// thead
			const hParts = ['<thead class="rv-aln-thead"><tr><td class="rv-aln-name">\u00a0</td>'];
			for (let col = 0; col < alnLen; col++) {
				const bg = colColor[col] ? colColor[col].replace('72%', '88%').replace('62%', '80%') : null;
				hParts.push(`<th class="rv-aln-c"${bg ? ` style="background:${bg}"` : ''}>${numRow[col]}</th>`);
			}
			hParts.push('</tr></thead>');
			// tfoot
			const fParts = ['<tfoot class="rv-aln-tfoot"><tr><td class="rv-aln-name">SS_cons</td>'];
			for (let col = 0; col < alnLen; col++) {
				const ch = col < (alnStruct?.length || 0) ? alnStruct[col] : '.';
				const fg = colColor[col] ? colColor[col].replace('72%', '38%').replace('62%', '32%') : muted;
				fParts.push(`<td class="rv-aln-c" style="color:${fg}">${esc(ch)}</td>`);
			}
			fParts.push('</tr></tfoot>');
			this._alnViewEl.innerHTML = `<div class="rv-aln-scroll"><table class="rv-aln-table">` + hParts.join('') + `<tbody>` + `<tr class="rv-sp-t"><td colspan="${alnLen+1}" style="padding:0;border:0;height:0"></td></tr>` + `<tr class="rv-sp-b"><td colspan="${alnLen+1}" style="padding:0;border:0;height:0"></td></tr>` + `</tbody>` + fParts.join('') + `</table></div>`;
			const scroll = this._alnViewEl.querySelector('.rv-aln-scroll');
			const tbody = this._alnViewEl.querySelector('tbody');
			const spTd_t = tbody.querySelector('.rv-sp-t td');
			const spTd_b = tbody.querySelector('.rv-sp-b td');
			const spB_el = tbody.querySelector('.rv-sp-b');
			const buildRow = (r) => {
				const {
					name,
					seq
				} = validSeqs[r];
				const parts = [`<tr><td class="rv-aln-name" title="${esc(name)}">${esc(name.slice(0,13))}</td>`];
				for (let col = 0; col < alnLen; col++) {
					const ch = col < seq.length ? seq[col] : '-';
					const isGap = ch === '-' || ch === '.';
					const bg = !isGap && colColor[col] ? colColor[col] : null;
					const st = bg ? `background:${bg};color:#222;` : (isGap ? `color:${muted};` : '');
					parts.push(`<td class="rv-aln-c"${st ? ` style="${st}"` : ''}>${esc(ch)}</td>`);
				}
				parts.push('</tr>');
				return parts.join('');
			};
			let rowH = 20,
				lastFirst = -1,
				lastLast = -1;
			const BUFFER = 8;
			const updateRows = () => {
				const scrollTop = scroll.scrollTop;
				const visH = scroll.clientHeight || 400;
				const firstVis = Math.max(0, Math.floor(scrollTop / rowH) - BUFFER);
				const lastVis = Math.min(validSeqs.length - 1, Math.ceil((scrollTop + visH) / rowH) + BUFFER);
				if (firstVis === lastFirst && lastVis === lastLast) return;
				lastFirst = firstVis;
				lastLast = lastVis;
				const rowParts = [];
				for (let r = firstVis; r <= lastVis; r++) rowParts.push(buildRow(r));
				spTd_t.style.height = (firstVis * rowH) + 'px';
				spTd_b.style.height = (Math.max(0, validSeqs.length - 1 - lastVis) * rowH) + 'px';
				let el = tbody.querySelector('.rv-sp-t').nextSibling;
				while (el && el !== spB_el) {
					const next = el.nextSibling;
					tbody.removeChild(el);
					el = next;
				}
				const tmp = document.createElement('table');
				tmp.innerHTML = `<tbody>${rowParts.join('')}</tbody>`;
				const frag = document.createDocumentFragment();
				const nb = tmp.querySelector('tbody');
				while (nb.firstChild) frag.appendChild(nb.firstChild);
				tbody.insertBefore(frag, spB_el);
			};
			scroll.addEventListener('scroll', updateRows);
			requestAnimationFrame(() => {
				const testTbl = document.createElement('table');
				testTbl.className = 'rv-aln-table';
				testTbl.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none';
				testTbl.innerHTML = `<tbody>${buildRow(0)}</tbody>`;
				this._alnViewEl.appendChild(testTbl);
				const tr = testTbl.querySelector('tr');
				if (tr && tr.offsetHeight > 0) rowH = tr.offsetHeight;
				this._alnViewEl.removeChild(testTbl);
				spTd_b.style.height = (validSeqs.length * rowH) + 'px';
				updateRows();
			});
		}
		// End of class
	}
	// Export
	if (typeof module !== 'undefined' && module.exports) {
		module.exports = RFviewJS; // CommonJS
	} else {
		global.RFviewJS = RFviewJS; // Browser global
	}
	// Static parser exports (useful for Electron renderer or server-side use)
	RFviewJS.parseDbFile = parseDbFile;
	RFviewJS.parseCTFile = parseCTFile;
	RFviewJS.parseRdatFile = parseRdatFile;
	RFviewJS.parseDpFile = parseDpFile;
	RFviewJS.parseStockholmFile = parseStockholmFile;
	// Draw every column of Stockholm alignments parsed from now on (see _stoPlotGaps)
	Object.defineProperty(RFviewJS, 'plotGaps', { get: () => _stoPlotGaps, set: v => { _stoPlotGaps = !!v; } });
	RFviewJS.parseStockholmFileChunked = parseStockholmFileChunked;
	RFviewJS.parseXmlReactivity = parseXmlReactivity;
	RFviewJS.parsePairAnnotFile = parsePairAnnotFile;
	RFviewJS.parseLwFile = parseLwFile;
	RFviewJS.looksLikeLw = looksLikeLw;
	RFviewJS.looksLikeLayout = looksLikeLayout;
	RFviewJS.parseCovFile = parseCovFile;
	RFviewJS.parseHelixCovFile = parseHelixCovFile;
	RFviewJS.buildAnnotColorMap = buildAnnotColorMap;
	RFviewJS.ANNOT_MISSING_KEY = ANNOT_MISSING_KEY;
}(typeof globalThis !== 'undefined' ? globalThis : typeof window !== 'undefined' ? window : this));
