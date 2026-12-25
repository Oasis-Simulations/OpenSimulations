export const css = `
.ol3d{position:relative;isolation:isolate;width:100%;height:100%;min-height:120px;overflow:hidden;background:#cfd7da;color:#15181b;font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif;outline:none;touch-action:none;user-select:none;-webkit-user-select:none}
.ol3d:focus-visible:not([data-pointer])::after{content:"";position:absolute;inset:0;border:2px solid #15181b;box-shadow:inset 0 0 0 1px #fff;pointer-events:none;z-index:6}
.ol3d canvas{display:block;outline:none}
.ol3d-layer{position:absolute;inset:0;overflow:hidden;pointer-events:none;z-index:1}
.ol3d-tag{position:absolute;left:0;top:0;width:max-content;max-width:min(350px,calc(100% - 12px));background:rgba(24,29,32,.92);color:#f5f6f5;border-radius:3px;font-size:12px;line-height:15px;transition:opacity .14s linear;will-change:transform}
.ol3d-tag[data-off]{visibility:hidden;transition:opacity .14s linear,visibility 0s linear .14s}
.ol3d-tag:focus{outline:none}
.ol3d-tag p{margin:0;padding:3px 7px;display:flex;align-items:center;gap:5px;white-space:nowrap}
.ol3d-tag b{flex:none;max-width:100%;font-weight:600;white-space:normal;overflow-wrap:anywhere}
.ol3d-tag svg+b{max-width:calc(100% - 15px)}
.ol3d-tag span{display:inline-flex;align-items:center;gap:3px;overflow:hidden;text-overflow:ellipsis}
.ol3d-tag svg{flex:none}
.ol3d-tag[data-strong]{outline:1px solid rgba(255,255,255,.75)}
.ol3d-tag:focus-visible{outline:2px solid #fff;box-shadow:0 0 0 4px #15181b}
.ol3d-tag .feed{flex-wrap:wrap;row-gap:1px;font-size:11px;padding:2px 7px 3px;border-top:1px solid rgba(255,255,255,.2);border-left:3px solid transparent}
.ol3d-tag em{font-style:normal;font-weight:600;font-size:10px;letter-spacing:.02em;color:#b9c2c7}
.ol3d-tag .hint{font-size:11px;padding:1px 7px 3px;color:#dfe4e6;white-space:normal}
.ol3d-lead{position:absolute;left:0;top:0;height:0;transform-origin:0 0;border-top:1.5px solid #fbfcfa;outline:1.5px solid rgba(24,29,32,.85);z-index:0;opacity:0}
.ol3d-lead[data-over]{z-index:2}
.ol3d-veil{position:absolute;inset:0;z-index:4;display:grid;place-items:center;background:#cfd7da;transition:opacity .45s ease .05s;pointer-events:none}
.ol3d-veil[data-off]{opacity:0;visibility:hidden;transition:opacity .45s ease,visibility 0s .5s}
.ol3d-veil p{margin:0;padding:8px 14px;background:#f7f8f7;border:1px solid #a9b1b5;border-radius:3px}
.ol3d-note{position:absolute;inset:0;z-index:5;display:grid;place-items:center;padding:24px;background:#dfe4e6;user-select:text;-webkit-user-select:text}
.ol3d-note div{max-width:44ch;background:#f9faf9;border:1px solid #a9b1b5;border-radius:4px;padding:20px 22px}
.ol3d-note h2{margin:0 0 6px;font-size:16px;line-height:1.3;font-weight:650}
.ol3d-note p{margin:0 0 10px}
.ol3d-note p:last-child{margin:0}
.ol3d-note button{font:inherit;font-weight:600;color:#fff;background:#15181b;border:0;border-radius:3px;padding:9px 14px;min-height:40px;cursor:pointer}
.ol3d-note button:focus-visible{outline:2px solid #15181b;outline-offset:2px}
.ol3d-stick{position:absolute;left:max(18px,env(safe-area-inset-left));bottom:max(22px,env(safe-area-inset-bottom));width:112px;height:112px;border-radius:50%;background:rgba(20,24,27,.28);border:2px solid rgba(255,255,255,.75);display:none;place-items:center;z-index:3;touch-action:none}
.ol3d-stick span{width:46px;height:46px;border-radius:50%;background:rgba(255,255,255,.92);border:1px solid rgba(20,24,27,.4)}
.ol3d-aim{position:absolute;left:50%;top:50%;width:6px;height:6px;margin:-3px;border-radius:50%;background:#fff;box-shadow:0 0 0 1.5px rgba(20,24,27,.75);z-index:2;pointer-events:none;display:none}
.ol3d[data-locked] .ol3d-aim{display:block}
@media (pointer:coarse){.ol3d-stick{display:grid}}
@media (prefers-reduced-motion:reduce){.ol3d-tag,.ol3d-tag[data-off],.ol3d-veil,.ol3d-veil[data-off]{transition:none}}
`;
