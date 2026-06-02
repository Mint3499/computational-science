/* InfinityCalc - Central UI Coordinator & State Manager */

import { API } from './api.js';
import { GraphingBoard } from './graphing.js';

// --- Global State ---
let expressionBuffer = "";
let lastResult = "";
let currentAuthTab = "login"; // "login" | "register"

// Initialize Graphing Board
let graphBoard;

// --- DOM Cache ---
const elements = {
    themeToggleBtn: document.getElementById('themeToggleBtn'),
    authGateBtn: document.getElementById('authGateBtn'),
    authGateText: document.getElementById('authGateText'),
    
    // Tab Navigation
    tabBtnCalc: document.getElementById('tabBtnCalc'),
    tabBtnGraph: document.getElementById('tabBtnGraph'),
    tabBtnHistory: document.getElementById('tabBtnHistory'),
    calcSection: document.getElementById('calcSection'),
    graphSection: document.getElementById('graphSection'),
    historySection: document.getElementById('historySection'),
    
    // Calculator Elements
    displayMain: document.getElementById('displayMain'),
    displaySub: document.getElementById('displaySub'),
    calcError: document.getElementById('calcError'),
    calcKeypad: document.getElementById('calcKeypad'),
    
    // Graphing Elements
    graphInput: document.getElementById('graphInput'),
    graphUpdateBtn: document.getElementById('graphUpdateBtn'),
    zoomInBtn: document.getElementById('zoomInBtn'),
    zoomOutBtn: document.getElementById('zoomOutBtn'),
    zoomResetBtn: document.getElementById('zoomResetBtn'),
    canvasContainer: document.getElementById('canvasContainer'),
    
    // History Elements
    historyFeed: document.getElementById('historyFeed'),
    clearHistoryBtn: document.getElementById('clearHistoryBtn'),
    authPromo: document.getElementById('authPromo'),
    
    // Auth Modal
    authModal: document.getElementById('authModal'),
    closeAuthModal: document.getElementById('closeAuthModal'),
    authTabLogin: document.getElementById('authTabLogin'),
    authTabRegister: document.getElementById('authTabRegister'),
    authForm: document.getElementById('authForm'),
    authUsername: document.getElementById('authUsername'),
    authPassword: document.getElementById('authPassword'),
    authSubmitBtn: document.getElementById('authSubmitBtn'),
    authError: document.getElementById('authError'),
};

// --- Initialisation Entrypoint ---
document.addEventListener('DOMContentLoaded', () => {
    // 1. Boot the custom HTML5 Canvas Graphing Board
    graphBoard = new GraphingBoard('graphCanvas', 'canvasContainer', 'graphReadout');
    
    // Plot a default starting equation so the user sees immediate graphing capability!
    try {
        graphBoard.plotFunction("x^2 - 4");
    } catch {}

    // 2. Load Auth State and Fetch Sync History
    refreshAuthState();
    
    // 3. Register Event Listeners
    setupKeyboardListeners();
    setupKeypadListeners();
    setupTabNavigation();
    setupAuthModalListeners();
    setupGraphingControls();
    
    // Theme Mode Toggle
    elements.themeToggleBtn.addEventListener('click', toggleTheme);
});

// --- Theme Management ---
function toggleTheme() {
    const isDark = document.body.classList.contains('dark-theme');
    if (isDark) {
        document.body.classList.replace('dark-theme', 'light-theme');
        elements.themeToggleBtn.innerHTML = '<span class="btn-icon">🌙</span>';
    } else {
        document.body.classList.replace('light-theme', 'dark-theme');
        elements.themeToggleBtn.innerHTML = '<span class="btn-icon">☀️</span>';
    }
    
    // Trigger graph redraw immediately so grid and font colors match the updated theme!
    if (graphBoard) {
        graphBoard.draw();
    }
}

// --- Mobile Tab Navigation ---
function setupTabNavigation() {
    const tabs = [
        { btn: elements.tabBtnCalc, panel: elements.calcSection },
        { btn: elements.tabBtnGraph, panel: elements.graphSection },
        { btn: elements.tabBtnHistory, panel: elements.historySection }
    ];

    tabs.forEach(tab => {
        if (tab.btn) {
            tab.btn.addEventListener('click', () => {
                tabs.forEach(t => {
                    t.btn.classList.remove('active');
                    t.panel.classList.remove('active-tab');
                });
                tab.btn.classList.add('active');
                tab.panel.classList.add('active-tab');
                
                // If switching to graphing, re-trigger canvas dimension updates
                if (tab.panel === elements.graphSection && graphBoard) {
                    setTimeout(() => graphBoard.resize(), 50);
                }
            });
        }
    });
}

// --- Calculator State & Keypad Event Binding ---
function updateDisplay() {
    // Main display shows the current buffer, or "0" if empty
    elements.displayMain.innerText = expressionBuffer || "0";
    
    // Sub-display shows the last calculated result, if present
    elements.displaySub.innerText = lastResult ? `= ${lastResult}` : "";
    elements.calcError.innerText = ""; // Clear errors on fresh input
}

function appendToBuffer(val) {
    // Basic syntax support: if last calculation is completed, starting typing numbers clears it,
    // but typing operators appends it to let the user carry over calculations!
    if (lastResult !== "" && expressionBuffer === "") {
        if (/^[0-9.pi(e]/.test(val) || val.startsWith('sin') || val.startsWith('cos') || val.startsWith('tan') || val.startsWith('sqrt') || val.startsWith('log') || val.startsWith('ln') || val.startsWith('abs')) {
            lastResult = "";
        } else {
            expressionBuffer = lastResult;
            lastResult = "";
        }
    }

    expressionBuffer += val;
    updateDisplay();
}

function handleBackspace() {
    if (expressionBuffer.length > 0) {
        // If backspacing over function commands (like "sin("), delete the entire word
        const funcMatch = expressionBuffer.match(/(sin\(|cos\(|tan\(|sqrt\(|log\(|ln\(|abs\()$/);
        if (funcMatch) {
            expressionBuffer = expressionBuffer.substring(0, expressionBuffer.length - funcMatch[0].length);
        } else {
            expressionBuffer = expressionBuffer.substring(0, expressionBuffer.length - 1);
        }
        updateDisplay();
    }
}

function handleClearAll() {
    expressionBuffer = "";
    lastResult = "";
    updateDisplay();
}

function handleClearEntry() {
    expressionBuffer = "";
    updateDisplay();
}

async function handleEvaluate() {
    if (!expressionBuffer || expressionBuffer.trim() === "") return;
    
    elements.calcError.innerText = "Evaluating...";
    
    try {
        const data = await API.calculate(expressionBuffer, false);
        if (data.success) {
            lastResult = data.result;
            expressionBuffer = "";
            updateDisplay();
            
            // Reload historical calculations to show the newly saved calculation
            if (API.isAuthenticated()) {
                loadHistory();
            }
        }
    } catch (err) {
        elements.calcError.innerText = err.message;
    }
}

function handlePlotActiveExpression() {
    let expr = expressionBuffer;
    if (!expr || expr.trim() === "") {
        // Fallback: try plotting the last completed calculation
        if (lastResult && !isNaN(parseFloat(lastResult))) {
            expr = lastResult;
        } else {
            elements.calcError.innerText = "Type a function (e.g. sin(x)) to plot.";
            return;
        }
    }

    // Force redirection to Graphing Tab on mobile to show the plotted curve immediately
    if (window.innerWidth <= 768) {
        elements.tabBtnGraph.click();
    }

    // Set Graph Panel Input and trigger graphing engine plot
    elements.graphInput.value = expr;
    plotEquation(expr);
}

function setupKeypadListeners() {
    const keypad = elements.calcKeypad;
    keypad.addEventListener('click', (e) => {
        const btn = e.target.closest('.key-btn');
        if (!btn) return;

        const action = btn.dataset.action;
        const val = btn.dataset.val;

        // Button action dispatcher
        switch (action) {
            case 'char':
            case 'op':
            case 'const':
            case 'func':
                appendToBuffer(val);
                break;
            case 'backspace':
                handleBackspace();
                break;
            case 'ac':
                handleClearAll();
                break;
            case 'c':
                handleClearEntry();
                break;
            case 'eval':
                handleEvaluate();
                break;
            case 'plot':
                handlePlotActiveExpression();
                break;
        }
    });
}

// --- Physical Keyboard Integration ---
function setupKeyboardListeners() {
    window.addEventListener('keydown', (e) => {
        // Ignore calculator hotkeys if typing inside credentials fields or graphing inputs
        if (document.activeElement.tagName === 'INPUT') return;

        let key = e.key;
        let btnToAnimate = null;

        if (key >= '0' && key <= '9') {
            appendToBuffer(key);
            btnToAnimate = document.getElementById(`key${key}`);
        } else if (key === '.') {
            appendToBuffer('.');
            btnToAnimate = document.getElementById('keyDot');
        } else if (key === '+') {
            appendToBuffer('+');
            btnToAnimate = document.getElementById('keyAdd');
        } else if (key === '-') {
            appendToBuffer('-');
            btnToAnimate = document.getElementById('keySub');
        } else if (key === '*') {
            appendToBuffer('*');
            btnToAnimate = document.getElementById('keyMul');
        } else if (key === '/') {
            appendToBuffer('/');
            btnToAnimate = document.getElementById('keyDiv');
        } else if (key === '%') {
            appendToBuffer('%');
            btnToAnimate = document.getElementById('keyMod');
        } else if (key === '^') {
            appendToBuffer('^');
            btnToAnimate = document.getElementById('keyPow');
        } else if (key === '(') {
            appendToBuffer('(');
            btnToAnimate = document.getElementById('keyOpenParen');
        } else if (key === ')') {
            appendToBuffer(')');
            btnToAnimate = document.getElementById('keyCloseParen');
        } else if (key === 'Enter') {
            e.preventDefault();
            handleEvaluate();
            btnToAnimate = document.getElementById('keyEquals');
        } else if (key === 'Backspace') {
            handleBackspace();
            btnToAnimate = document.getElementById('keyBack');
        } else if (key === 'Escape') {
            handleClearAll();
            btnToAnimate = document.getElementById('keyAC');
        } else if (key === 'c' || key === 'C') {
            handleClearEntry();
            btnToAnimate = document.getElementById('keyC');
        } else if (key === 'x' || key === 'X') {
            // Hotkey to append x in graphing expressions
            appendToBuffer('x');
        }

        // Trigger brief visual active state animation for keyboard feedback
        if (btnToAnimate) {
            btnToAnimate.classList.add('active');
            setTimeout(() => btnToAnimate.classList.remove('active'), 100);
        }
    });
}

// --- Interactive Graphing Panel Logic ---
function setupGraphingControls() {
    elements.graphUpdateBtn.addEventListener('click', () => {
        const val = elements.graphInput.value;
        plotEquation(val);
    });

    elements.graphInput.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
            plotEquation(elements.graphInput.value);
        }
    });

    // Zoom Buttons
    elements.zoomInBtn.addEventListener('click', () => graphBoard.zoom(true));
    elements.zoomOutBtn.addEventListener('click', () => graphBoard.zoom(false));
    elements.zoomResetBtn.addEventListener('click', () => graphBoard.resetView());
}

function plotEquation(expr) {
    if (!graphBoard) return;
    try {
        graphBoard.plotFunction(expr);
        
        // Log graphing event to history database if user is logged in
        if (API.isAuthenticated() && expr.trim() !== "") {
            API.calculate(expr, true)
                .then(() => loadHistory())
                .catch(() => {});
        }
    } catch (err) {
        elements.calcError.innerText = `Graph Error: ${err.message}`;
    }
}

// --- User Credentials Portal (Authentication) ---
function setupAuthModalListeners() {
    const authTriggers = document.querySelectorAll('.auth-trigger');
    authTriggers.forEach(t => {
        t.addEventListener('click', () => {
            if (API.isAuthenticated()) {
                // Log Out
                API.logout();
                refreshAuthState();
            } else {
                // Open Credentials Portal Modal
                elements.authError.innerText = "";
                elements.authUsername.value = "";
                elements.authPassword.value = "";
                elements.authModal.classList.add('active');
                switchAuthTab("login");
            }
        });
    });

    elements.closeAuthModal.addEventListener('click', () => {
        elements.authModal.classList.remove('active');
    });

    elements.authTabLogin.addEventListener('click', () => switchAuthTab("login"));
    elements.authTabRegister.addEventListener('click', () => switchAuthTab("register"));

    elements.authForm.addEventListener('submit', handleAuthSubmit);
}

function switchAuthTab(tab) {
    currentAuthTab = tab;
    if (tab === "login") {
        elements.authTabLogin.classList.add('active');
        elements.tabBtnHistory.innerText = "History";
        elements.authTabRegister.classList.remove('active');
        elements.authSubmitBtn.innerText = "Sign In";
    } else {
        elements.authTabRegister.classList.add('active');
        elements.authTabLogin.classList.remove('active');
        elements.authSubmitBtn.innerText = "Register Account";
    }
}

async function handleAuthSubmit(e) {
    e.preventDefault();
    const username = elements.authUsername.value;
    const password = elements.authPassword.value;

    elements.authError.innerText = "";
    
    try {
        if (currentAuthTab === "login") {
            const data = await API.login(username, password);
            if (data.success) {
                elements.authModal.classList.remove('active');
                refreshAuthState();
            }
        } else {
            const data = await API.register(username, password);
            if (data.success) {
                // Automate sign in on registration success
                const loginData = await API.login(username, password);
                if (loginData.success) {
                    elements.authModal.classList.remove('active');
                    refreshAuthState();
                }
            }
        }
    } catch (err) {
        elements.authError.innerText = err.message;
    }
}

function refreshAuthState() {
    const isAuthed = API.isAuthenticated();
    if (isAuthed) {
        const name = API.getUsername();
        elements.authGateText.innerText = name;
        elements.authGateBtn.title = "Click to Log Out";
        elements.authPromo.style.display = "none";
        elements.clearHistoryBtn.style.visibility = "visible";
        loadHistory();
    } else {
        elements.authGateText.innerText = "Sign In";
        elements.authGateBtn.title = "Sign In to Sync History";
        elements.authPromo.style.display = "flex";
        elements.clearHistoryBtn.style.visibility = "hidden";
        elements.historyFeed.innerHTML = '<div class="empty-feed">Register or Sign In to sync calculations!</div>';
    }
}

// --- Synced Calculation History Feed ---
async function loadHistory() {
    try {
        const feed = await API.getHistory();
        renderHistory(feed);
    } catch (err) {
        console.warn("History Load Error: ", err.message);
    }
}

function renderHistory(items) {
    elements.historyFeed.innerHTML = "";
    
    if (!items || items.length === 0) {
        elements.historyFeed.innerHTML = '<div class="empty-feed">No calculations logged. Try evaluating math above!</div>';
        return;
    }

    // Render feed items (newest calculations on top)
    const reversedItems = [...items].reverse();
    
    reversedItems.forEach(item => {
        const card = document.createElement('div');
        card.className = "history-item";
        card.setAttribute('tabindex', '0');
        card.setAttribute('role', 'button');
        
        const timestamp = new Date(item.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        
        card.innerHTML = `
            <div class="hist-expr">${item.expression}</div>
            <div class="hist-res-row">
                <div class="hist-res">${item.result}</div>
                <div class="hist-badge">${item.isGraph ? 'Graph plotted' : timestamp}</div>
            </div>
        `;
        
        // Clicking history card loads expression back into calculator display!
        const loadHistoryItem = () => {
            expressionBuffer = item.expression;
            lastResult = item.result;
            updateDisplay();
            
            // If it was a plotted graph, sync the canvas immediately too!
            if (item.isGraph) {
                elements.graphInput.value = item.expression;
                plotEquation(item.expression);
            }
        };

        card.addEventListener('click', loadHistoryItem);
        card.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                loadHistoryItem();
            }
        });
        
        elements.historyFeed.appendChild(card);
    });
}

// Clear History
elements.clearHistoryBtn.addEventListener('click', async () => {
    if (confirm("Are you sure you want to clear your calculation history?")) {
        try {
            await API.clearHistory();
            loadHistory();
        } catch (err) {
            alert(`Error: ${err.message}`);
        }
    }
});
