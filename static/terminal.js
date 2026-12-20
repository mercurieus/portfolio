const consolePanel = document.querySelector("#console");
const scrollback = document.querySelector("#console-scroll");
const form = document.querySelector("#terminal");
const input = document.querySelector("#command");
const output = document.querySelector("#output");
const welcome = document.querySelector("#welcome");
const cwdLabel = document.querySelector("#cwd");
const beforeCaret = document.querySelector("#typed-before");
const afterCaret = document.querySelector("#typed-after");
const ghost = document.querySelector("#ghost");
const themeStatus = document.querySelector("#theme-status");
const crtStatus = document.querySelector("#crt-status");
const soundStatus = document.querySelector("#sound-status");
const themes = ["amber", "green", "cyan"];
const toggles = ["on", "off"];
const commands = {
  help: "Відкрити довідку",
  about: "Показати біо",
  skills: "Показати технічні навички",
  projects: "Показати проєкти",
  whoami: "Показати ім’я користувача",
  pwd: "Показати поточний каталог",
  "ls [шлях]": "Показати вміст каталогу",
  "cd [шлях]": "Змінити каталог",
  "cat <файл>": "Прочитати файл",
  history: "Показати історію",
  clear: "Очистити екран",
  "theme [колір]": "amber, green, cyan",
  "crt [on|off]": "Перемкнути CRT",
  "sound [on|off]": "Перемкнути звук клавіш",
};
const commandNames = Object.keys(commands).map(name => name.split(" ")[0]);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const storageKey = "mercurieus.shell.history";
let history = [];
try {
  const saved = JSON.parse(localStorage.getItem(storageKey));
  if (Array.isArray(saved)) history = saved.filter(item => typeof item === "string").slice(-100);
} catch {
  // The terminal also works when browser storage is unavailable.
}
let historyIndex = history.length;
let draft = "";
let cwd = [];
let files = [];
let theme = "amber";
let crt = !reducedMotion.matches;
let sound = false;
let audio;
let finishOutput;

function resolve(path) {
  const absolute = path === "~" || path.startsWith("~/") || path.startsWith("/");
  const parts = absolute ? [] : [...cwd];
  for (const part of path.replace(/^~(?=\/|$)/, "").split("/")) {
    if (part === "..") parts.pop();
    else if (part && part !== ".") parts.push(part);
  }
  return parts.join("/");
}

function setPath(path) {
  cwd = path ? path.split("/") : [];
  cwdLabel.textContent = path ? "~/" + path : "~";
  document.querySelector("#status-path").textContent = cwdLabel.textContent;
}

function scrollToPrompt() {
  scrollback.scrollTop = scrollback.scrollHeight;
}

function print(response, type = "pre") {
  const result = document.createElement(type === "html" ? "div" : type);
  if (type === "html") {
    result.className = "rendered";
    result.innerHTML = response; // Hugo-rendered content from local Markdown.
  } else result.textContent = response;
  output.lastElementChild.append(result);
  if (response) animateOutput(result);
  scrollToPrompt();
  return result;
}

function echo(line) {
  const entry = document.createElement("section");
  const prompt = document.createElement("p");
  prompt.className = "echo";
  prompt.textContent = "mercurieus@portfolio:" + cwdLabel.textContent + "$ " + line;
  entry.append(prompt);
  output.append(entry);
  scrollToPrompt();
}

function names(path) {
  const prefix = path ? path + "/" : "";
  return [...new Set(files.filter(file => file.path.startsWith(prefix)).map(file => {
    const relative = file.path.slice(prefix.length);
    const first = relative.split("/")[0];
    return relative.includes("/") ? first + "/" : first;
  }))];
}

function read(path) {
  const file = files.find(page => page.path === path);
  if (file) print(file.html, "html");
  else print("cat: файл не знайдено");
}

function list(path) {
  const entries = names(path);
  if (!entries.length) {
    print("ls: каталог не знайдено");
    return;
  }
  const listing = print("", "ul");
  listing.className = "listing";
  for (const name of entries) {
    const row = document.createElement("li");
    const fullPath = [path, name].filter(Boolean).join("/");
    const page = files.find(file => file.path === fullPath);
    const action = document.createElement(page ? "a" : "button");
    action.textContent = name;
    if (page) action.href = page.url;
    else action.type = "button";
    action.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      run((page ? "cat ~/" : "ls ~/") + fullPath);
      focusCommand();
    });
    row.append(action);
    if (page) row.append(document.createTextNode("  ·  " + page.title));
    listing.append(row);
  }
  animateOutput(listing);
  scrollToPrompt();
}

function updateStatus() {
  document.documentElement.dataset.theme = theme;
  consolePanel.dataset.crt = crt ? "on" : "off";
  themeStatus.querySelector("b").textContent = theme;
  for (const [button, active] of [[crtStatus, crt], [soundStatus, sound]]) {
    button.querySelector("b").textContent = active ? "on" : "off";
    button.setAttribute("aria-pressed", String(active));
  }
}

function unlockAudio() {
  if (!sound || !window.AudioContext) return;
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") audio.resume().catch(() => {});
  } catch {
    // Audio can be unavailable independently of the terminal.
  }
}

function clickSound(character, source, delay = 0) {
  if (!sound || audio?.state !== "running" || character === " ") return;
  const isReturn = character === "\n";
  const isKey = source === "key";
  const pitch = character.codePointAt(0) % 31;
  const oscillator = audio.createOscillator();
  const envelope = audio.createGain();
  const start = audio.currentTime + delay;
  const duration = isReturn ? 0.05 : 0.015 + (pitch % 4) * 0.003;
  oscillator.type = isKey ? "square" : "triangle";
  const frequency = isReturn ? 160 : (isKey ? 1250 : 460) + pitch * (isKey ? 29 : 19);
  oscillator.frequency.setValueAtTime(frequency, start);
  oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.55, start + duration);
  envelope.gain.setValueAtTime(0.0001, start);
  envelope.gain.linearRampToValueAtTime(isReturn ? 0.023 : isKey ? 0.019 : 0.012, start + 0.002);
  envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(envelope).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

function animateOutput(result) {
  finishOutput?.();
  const walker = document.createTreeWalker(result, NodeFilter.SHOW_TEXT);
  const segments = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (node.length) segments.push({ node, text: node.data });
  }
  const characterCount = segments.reduce((count, segment) => count + segment.text.length, 0);
  if (!characterCount || (reducedMotion.matches && !sound)) return;

  // Play the output in DOM order while preserving formatted Markdown and links.
  result.setAttribute("inert", "");
  result.setAttribute("aria-hidden", "true");
  const reveal = !reducedMotion.matches;
  if (reveal) for (const { node } of segments) node.data = "";
  let segmentIndex = 0;
  let offset = 0;
  const timer = setInterval(() => {
    for (let beat = 0; beat < 2 && segmentIndex < segments.length; beat++) {
      const { node, text } = segments[segmentIndex];
      const character = String.fromCodePoint(text.codePointAt(offset));
      offset += character.length;
      if (reveal) node.data = text.slice(0, offset);
      clickSound(character, "output", beat * 0.012);
      if (offset === text.length) {
        segmentIndex++;
        offset = 0;
      }
    }
    scrollToPrompt();
    if (segmentIndex === segments.length) finishOutput();
  }, 24);

  finishOutput = () => {
    clearInterval(timer);
    for (const { node, text } of segments) node.data = text;
    result.removeAttribute("inert");
    result.removeAttribute("aria-hidden");
    finishOutput = undefined;
    scrollToPrompt();
  };
}

function help() {
  print("PORTFOLIO(1)               ДОВІДКА\n\n" +
    Object.entries(commands).map(([name, description]) => name.padEnd(18) + description).join("\n"));
}

function run(raw) {
  finishOutput?.();
  const line = raw.trim();
  if (!line) return;
  if (history.at(-1) !== line) history.push(line);
  if (history.length > 100) history.shift();
  try {
    localStorage.setItem(storageKey, JSON.stringify(history));
  } catch {
    // History remains available for this session.
  }
  historyIndex = history.length;
  draft = "";
  echo(line);
  const [command, ...args] = line.split(/\s+/);
  const arg = args.join(" ");
  switch (command) {
    case "help": help(); break;
    case "whoami": print("mercurieus"); break;
    case "pwd": print(cwdLabel.textContent); break;
    case "about": read("about.md"); break;
    case "skills": read("skills.md"); break;
    case "projects": list("projects"); break;
    case "ls": list(resolve(arg)); break;
    case "cd": {
      const path = resolve(arg || "~");
      if (path && !names(path).length) print("cd: каталог не знайдено");
      else setPath(path);
      break;
    }
    case "cat": read(resolve(arg)); break;
    case "history": print(history.map((item, index) => (index + 1) + "  " + item).join("\n")); break;
    case "clear": clear(); break;
    case "theme":
      if (themes.includes(arg)) theme = arg;
      print(arg && !themes.includes(arg) ? "theme: " + themes.join(", ") : "theme: " + theme);
      break;
    case "crt":
      if (toggles.includes(arg)) crt = arg === "on";
      print(arg && !toggles.includes(arg) ? "crt [on|off]" : "crt: " + (crt ? "on" : "off"));
      break;
    case "sound":
      if (toggles.includes(arg)) sound = arg === "on";
      unlockAudio();
      clickSound("s", "key");
      print(arg && !toggles.includes(arg) ? "sound [on|off]" : "sound: " + (sound ? "on" : "off"));
      break;
    default: print(command + ": команду не знайдено. Введи help.");
  }
  updateStatus();
  scrollToPrompt();
}

function clear() {
  finishOutput?.();
  welcome.hidden = true;
  output.replaceChildren();
  scrollToPrompt();
}

function candidates() {
  const value = input.value.trimStart();
  if (!/\s/.test(value)) return commandNames.filter(name => name.startsWith(value));
  const [command, part = "", extra] = value.split(/\s+/);
  if (extra !== undefined) return [];
  if (command === "theme") return themes.filter(item => item.startsWith(part));
  if (command === "crt" || command === "sound") return toggles.filter(item => item.startsWith(part));
  if (!["cd", "ls", "cat"].includes(command)) return [];
  const base = part.slice(0, part.lastIndexOf("/") + 1);
  return names(resolve(base))
    .filter(name => command !== "cd" || name.endsWith("/"))
    .map(name => base + name)
    .filter(name => name.startsWith(part));
}

function updateInput() {
  const caret = input.selectionEnd;
  beforeCaret.textContent = input.value.slice(0, caret);
  afterCaret.textContent = input.value.slice(caret);
  ghost.textContent = "";
  const display = beforeCaret.parentElement;
  display.scrollLeft = Math.max(0, beforeCaret.offsetWidth - display.clientWidth + 22);
  if (!input.value.trim() || caret !== input.value.length || caret !== input.selectionStart) return;
  const word = input.value.split(/\s+/).at(-1);
  const matches = candidates();
  if (!matches.length) return;
  let prefix = matches[0];
  for (const match of matches.slice(1)) {
    while (!match.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  ghost.textContent = prefix.slice(word.length);
}

function focusCommand() {
  input.focus({ preventScroll: true });
  scrollToPrompt();
}

form.addEventListener("submit", event => {
  event.preventDefault();
  clickSound("\n", "key");
  run(input.value);
  input.value = "";
  updateInput();
});
input.addEventListener("input", event => {
  finishOutput?.();
  updateInput();
  unlockAudio();
  if (!event.isComposing) clickSound(event.data?.at(-1) || "⌫", "key");
});
input.addEventListener("click", updateInput);
input.addEventListener("keyup", updateInput);
input.addEventListener("keydown", event => {
  if (event.isComposing) return;
  const wasPrinting = Boolean(finishOutput);
  finishOutput?.();
  if (wasPrinting && event.key === "Escape") return;
  if (event.ctrlKey && event.key.toLowerCase() === "l") {
    event.preventDefault();
    clear();
  } else if (event.ctrlKey && event.key.toLowerCase() === "c" && input.selectionStart === input.selectionEnd) {
    event.preventDefault();
    echo(input.value + "^C");
    input.value = "";
  } else if (!event.shiftKey && ["Tab", "ArrowRight"].includes(event.key) && ghost.textContent) {
    event.preventDefault();
    input.value += ghost.textContent;
    input.setSelectionRange(input.value.length, input.value.length);
  } else if (event.key === "Tab" && !event.shiftKey && input.value.trim() && candidates().length > 1) {
    echo(input.value);
    print(candidates().join("  "));
  } else if (["ArrowUp", "ArrowDown"].includes(event.key) && history.length) {
    event.preventDefault();
    if (historyIndex === history.length) draft = input.value;
    const direction = event.key === "ArrowUp" ? -1 : 1;
    historyIndex = Math.max(0, Math.min(history.length, historyIndex + direction));
    input.value = history[historyIndex] ?? draft;
  }
  updateInput();
});

async function boot() {
  const screen = document.querySelector("#boot");
  const content = document.querySelector("#welcome-content");
  const lines = [
    "mercurieus shell",
    "~/projects mounted (" + files.filter(file => file.path.startsWith("projects/")).length + " files)",
    "history loaded (" + history.length + " entries)",
    "phosphor display ready",
  ];
  screen.hidden = false;
  content.hidden = true;
  const instant = reducedMotion.matches;
  for (const line of lines) {
    const row = document.createElement("p");
    const status = document.createElement("b");
    status.textContent = "[ OK ]";
    row.append(status, " " + line);
    screen.append(row);
    if (!instant) await new Promise(resolve => setTimeout(resolve, 105));
  }
  content.hidden = false;
}

fetch(form.dataset.index).then(response => {
  if (!response.ok) throw new Error("Content unavailable");
  return response.json();
}).then(async pages => {
  files = pages;
  await boot();
  for (const element of [form, themeStatus, crtStatus, soundStatus,
    document.querySelector("#prompt-help")]) element.hidden = false;
  updateStatus();
  for (const control of document.querySelectorAll("[data-command]")) {
    control.hidden = false;
    control.addEventListener("click", event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      run(control.dataset.command);
      focusCommand();
    });
  }
  themeStatus.addEventListener("click", () => run("theme " + themes[(themes.indexOf(theme) + 1) % themes.length]));
  crtStatus.addEventListener("click", () => run("crt " + (crt ? "off" : "on")));
  soundStatus.addEventListener("click", () => run("sound " + (sound ? "off" : "on")));
  if (matchMedia("(pointer: fine)").matches) focusCommand();
}).catch(() => {
  // Welcome links remain available as ordinary Hugo pages.
});
