/* InfinityCalc - Interactive HTML5 Canvas Graphing Engine */

// --- 1. Client-Side Safe Math Compiler (Shunting-Yard & Postfix Evaluator) ---
// This allows high-performance 60fps local evaluations for graphing curves during dragging/zooming,
// bypassing server latency while remaining strictly secure (zero eval usage).

function tokenize(str) {
    const tokens = [];
    let i = 0;
    // Replace names with lowercase, remove spaces, handle implicit multiplication for coefficients (like "2x")
    let expr = str.replace(/\s+/g, '').toLowerCase();
    
    // Add implicit multiplication between number and variable/parenthesis/function
    expr = expr.replace(/(\d+)(x|\(|sin|cos|tan|sqrt|log|ln|abs|pi|e)/g, '$1*$2');
    expr = expr.replace(/(x|pi|e)(\(|sin|cos|tan|sqrt|log|ln|abs)/g, '$1*$2');
    expr = expr.replace(/\)(\(|x|sin|cos|tan|sqrt|log|ln|abs|pi|e|\d)/g, ')*$1');

    while (i < expr.length) {
        const char = expr[i];
        
        if ('+-*/%^()'.includes(char)) {
            tokens.push({ type: 'OP', val: char });
            i++;
            continue;
        }
        
        if (/[0-9.]/.test(char)) {
            let val = '';
            while (i < expr.length && /[0-9.]/.test(expr[i])) {
                val += expr[i];
                i++;
            }
            tokens.push({ type: 'NUM', val: parseFloat(val) });
            continue;
        }
        
        if (/[a-z]/.test(char)) {
            let val = '';
            while (i < expr.length && /[a-z]/.test(expr[i])) {
                val += expr[i];
                i++;
            }
            if (val === 'x') {
                tokens.push({ type: 'VAR', val: 'x' });
            } else if (val === 'pi') {
                tokens.push({ type: 'CONST', val: Math.PI });
            } else if (val === 'e') {
                tokens.push({ type: 'CONST', val: Math.E });
            } else if (['sin', 'cos', 'tan', 'sqrt', 'log', 'ln', 'abs'].includes(val)) {
                tokens.push({ type: 'FUNC', val });
            } else {
                throw new Error(`Unknown name: ${val}`);
            }
            continue;
        }
        
        throw new Error(`Invalid symbol: ${char}`);
    }
    return tokens;
}

function preprocessTokens(rawTokens) {
    const tokens = [];
    for (let i = 0; i < rawTokens.length; i++) {
        const curr = rawTokens[i];
        if (curr.type === 'OP' && (curr.val === '-' || curr.val === '+')) {
            const prev = i > 0 ? rawTokens[i - 1] : null;
            // It is unary if it is at the beginning, or follows another operator, or an open parenthesis
            const isUnary = !prev || (prev.type === 'OP' && prev.val !== ')') || prev.val === '(';
            if (isUnary) {
                tokens.push({ type: 'UNARY', val: curr.val === '-' ? 'u-' : 'u+' });
                continue;
            }
        }
        tokens.push(curr);
    }
    return tokens;
}

const PRECEDENCE = {
    '+': 1, '-': 1,
    '*': 2, '/': 2, '%': 2,
    '^': 3,
    'u-': 4, 'u+': 4,
    'FUNC': 5
};

const ASSOCIATIVITY = {
    '+': 'L', '-': 'L',
    '*': 'L', '/': 'L', '%': 'L',
    '^': 'R',
    'u-': 'R', 'u+': 'R'
};

function infixToPostfix(tokens) {
    const outputQueue = [];
    const operatorStack = [];
    
    for (const token of tokens) {
        if (token.type === 'NUM' || token.type === 'CONST' || token.type === 'VAR') {
            outputQueue.push(token);
        } else if (token.type === 'FUNC') {
            operatorStack.push(token);
        } else if (token.type === 'OP' && token.val === '(') {
            operatorStack.push(token);
        } else if (token.type === 'OP' && token.val === ')') {
            while (operatorStack.length > 0 && operatorStack[operatorStack.length - 1].val !== '(') {
                outputQueue.push(operatorStack.pop());
            }
            if (operatorStack.length === 0) {
                throw new Error("Parentheses mismatch.");
            }
            operatorStack.pop(); // Pop open parenthesis
            if (operatorStack.length > 0 && operatorStack[operatorStack.length - 1].type === 'FUNC') {
                outputQueue.push(operatorStack.pop());
            }
        } else if (token.type === 'OP' || token.type === 'UNARY') {
            const o1 = token;
            let o2 = operatorStack[operatorStack.length - 1];
            
            while (o2 && (o2.type === 'OP' || o2.type === 'UNARY' || o2.type === 'FUNC') && (
                (o2.type === 'FUNC') ||
                (PRECEDENCE[o2.val] > PRECEDENCE[o1.val]) ||
                (PRECEDENCE[o2.val] === PRECEDENCE[o1.val] && ASSOCIATIVITY[o1.val] === 'L')
            )) {
                outputQueue.push(operatorStack.pop());
                o2 = operatorStack[operatorStack.length - 1];
            }
            operatorStack.push(o1);
        }
    }
    
    while (operatorStack.length > 0) {
        const top = operatorStack.pop();
        if (top.val === '(' || top.val === ')') {
            throw new Error("Parentheses mismatch.");
        }
        outputQueue.push(top);
    }
    
    return outputQueue;
}

function evaluatePostfix(postfix, xVal) {
    const stack = [];
    
    for (const token of postfix) {
        if (token.type === 'NUM' || token.type === 'CONST') {
            stack.push(token.val);
        } else if (token.type === 'VAR') {
            stack.push(xVal);
        } else if (token.type === 'UNARY') {
            if (stack.length < 1) throw new Error("Malformed expression.");
            const val = stack.pop();
            stack.push(token.val === 'u-' ? -val : val);
        } else if (token.type === 'FUNC') {
            if (stack.length < 1) throw new Error("Malformed expression.");
            const val = stack.pop();
            switch (token.val) {
                case 'sin': stack.push(Math.sin(val)); break;
                case 'cos': stack.push(Math.cos(val)); break;
                case 'tan': stack.push(Math.tan(val)); break;
                case 'sqrt': stack.push(Math.sqrt(val)); break;
                case 'log': stack.push(Math.log10(val)); break;
                case 'ln': stack.push(Math.log(val)); break;
                case 'abs': stack.push(Math.abs(val)); break;
            }
        } else if (token.type === 'OP') {
            if (stack.length < 2) throw new Error("Malformed expression.");
            const b = stack.pop();
            const a = stack.pop();
            switch (token.val) {
                case '+': stack.push(a + b); break;
                case '-': stack.push(a - b); break;
                case '*': stack.push(a * b); break;
                case '/': stack.push(a / b); break;
                case '%': stack.push(a % b); break;
                case '^': stack.push(Math.pow(a, b)); break;
            }
        }
    }
    
    if (stack.length !== 1) {
        throw new Error("Evaluation error.");
    }
    return stack[0];
}

// Helper compilation function: String -> PostfixQueue
function compileExpression(exprStr) {
    const rawTokens = tokenize(exprStr);
    const preprocessed = preprocessTokens(rawTokens);
    return infixToPostfix(preprocessed);
}


// --- 2. Interactive Graphing Board Canvas Class ---
export class GraphingBoard {
    constructor(canvasId, containerId, readoutId) {
        this.canvas = document.getElementById(canvasId);
        this.container = document.getElementById(containerId);
        this.readout = document.getElementById(readoutId);
        this.ctx = this.canvas.getContext('2d');
        
        // Canvas State
        this.centerX = 0; // In screen pixels, origin of Cartesian Plane
        this.centerY = 0;
        this.scale = 40;  // Pixels per math unit (1 unit = 40px)
        this.minScale = 5;
        this.maxScale = 1000;
        
        // Active mathematical formula compiled queue
        this.compiledQueue = null;
        this.expressionString = "";
        
        // Interaction Trackers
        this.isDragging = false;
        this.dragStartX = 0;
        this.dragStartY = 0;
        
        this.mouseX = 0;
        this.mouseY = 0;
        this.hovering = false;

        // Initialize Canvas DIMS
        this.resize();
        this.resetView();
        this.bindEvents();
    }

    resetView() {
        this.centerX = this.canvas.width / (2 * this.getDpi());
        this.centerY = this.canvas.height / (2 * this.getDpi());
        this.scale = 45;
        this.draw();
    }

    getDpi() {
        return window.devicePixelRatio || 1;
    }

    resize() {
        const dpi = this.getDpi();
        const rect = this.container.getBoundingClientRect();
        
        // Save current graph coordinates to keep view centered after resize
        const mathCenterX = (this.canvas.width / (2 * dpi) - this.centerX) / this.scale;
        const mathCenterY = (this.centerY - this.canvas.height / (2 * dpi)) / this.scale;

        this.canvas.width = rect.width * dpi;
        this.canvas.height = rect.height * dpi;
        this.canvas.style.width = `${rect.width}px`;
        this.canvas.style.height = `${rect.height}px`;

        // Restore center in new dimensions
        this.centerX = (this.canvas.width / (2 * dpi)) - (mathCenterX * this.scale);
        this.centerY = (this.canvas.height / (2 * dpi)) + (mathCenterY * this.scale);

        this.draw();
    }

    // Convert screen coordinates to Cartesian mathematical coordinates
    toMathCoords(screenX, screenY) {
        const x = (screenX - this.centerX) / this.scale;
        const y = (this.centerY - screenY) / this.scale;
        return { x, y };
    }

    // Convert Cartesian coordinates to screen pixel coordinates
    toScreenCoords(mathX, mathY) {
        const x = this.centerX + (mathX * this.scale);
        const y = this.centerY - (mathY * this.scale);
        return { x, y };
    }

    /**
     * Update active function expression and trigger redraw
     * @param {string} expr - math function in terms of x
     */
    plotFunction(expr) {
        if (!expr || expr.trim() === "") {
            this.compiledQueue = null;
            this.expressionString = "";
            this.draw();
            return true;
        }

        try {
            this.compiledQueue = compileExpression(expr);
            this.expressionString = expr;
            this.draw();
            return true;
        } catch (err) {
            console.warn("Graph Parser Error: ", err.message);
            throw err; // bubble up to UI display
        }
    }

    // Bind event listeners for zoom, pan, and coordinate tracking
    bindEvents() {
        // Drag to Pan
        this.canvas.addEventListener('mousedown', (e) => {
            this.isDragging = true;
            this.dragStartX = e.clientX - this.centerX;
            this.dragStartY = e.clientY - this.centerY;
        });

        window.addEventListener('mousemove', (e) => {
            const rect = this.canvas.getBoundingClientRect();
            this.mouseX = e.clientX - rect.left;
            this.mouseY = e.clientY - rect.top;
            
            if (this.mouseX >= 0 && this.mouseX <= rect.width && this.mouseY >= 0 && this.mouseY <= rect.height) {
                this.hovering = true;
            } else {
                this.hovering = false;
            }

            if (this.isDragging) {
                this.centerX = e.clientX - this.dragStartX;
                this.centerY = e.clientY - this.dragStartY;
                this.draw();
            } else if (this.hovering) {
                this.draw(); // Update crosshair readout
            }
        });

        window.addEventListener('mouseup', () => {
            this.isDragging = false;
        });

        // Zoom centered on Mouse Cursor
        this.canvas.addEventListener('wheel', (e) => {
            e.preventDefault();
            const rect = this.canvas.getBoundingClientRect();
            const mX = e.clientX - rect.left;
            const mY = e.clientY - rect.top;

            // Math coordinate under cursor before zoom
            const targetMath = this.toMathCoords(mX, mY);

            // Compute new zoom scale factor
            let factor = e.deltaY < 0 ? 1.15 : 0.85;
            let nextScale = this.scale * factor;

            if (nextScale < this.minScale) nextScale = this.minScale;
            if (nextScale > this.maxScale) nextScale = this.maxScale;

            this.scale = nextScale;

            // Reposition center so coordinates under cursor remain anchored
            this.centerX = mX - (targetMath.x * this.scale);
            this.centerY = mY + (targetMath.y * this.scale);

            this.draw();
        }, { passive: false });

        // Handle window resize dynamically
        window.addEventListener('resize', () => this.resize());
    }

    zoom(zoomIn) {
        const factor = zoomIn ? 1.3 : 0.7;
        const dpi = this.getDpi();
        const mX = this.canvas.width / (2 * dpi);
        const mY = this.canvas.height / (2 * dpi);

        const targetMath = this.toMathCoords(mX, mY);
        let nextScale = this.scale * factor;
        
        if (nextScale < this.minScale) nextScale = this.minScale;
        if (nextScale > this.maxScale) nextScale = this.maxScale;

        this.scale = nextScale;
        this.centerX = mX - (targetMath.x * this.scale);
        this.centerY = mY + (targetMath.y * this.scale);
        this.draw();
    }

    /**
     * Compute optimized grid intervals (ticks: 1, 2, 5, 10...) based on zoom scale
     */
    getGridInterval() {
        const idealSpacingPixels = 60;
        const idealUnits = idealSpacingPixels / this.scale;
        
        // Logarithm base 10 of ideal spacing
        const log = Math.log10(idealUnits);
        const floorLog = Math.floor(log);
        const ratio = idealUnits / Math.pow(10, floorLog);
        
        let multiplier;
        if (ratio < 1.5) multiplier = 1;
        else if (ratio < 3.5) multiplier = 2;
        else if (ratio < 7.5) multiplier = 5;
        else multiplier = 10;
        
        return multiplier * Math.pow(10, floorLog);
    }

    // Core Drawer Engine
    draw() {
        const dpi = this.getDpi();
        const width = this.canvas.width / dpi;
        const height = this.canvas.height / dpi;
        
        this.ctx.save();
        this.ctx.scale(dpi, dpi);
        
        // 1. Clear background
        this.ctx.clearRect(0, 0, width, height);

        // Fetch visual tokens from active theme style properties
        const style = getComputedStyle(document.body);
        const textPrimary = style.getPropertyValue('--text-primary').trim();
        const textMuted = style.getPropertyValue('--text-muted').trim();
        const gridMajor = style.getPropertyValue('--grid-major').trim();
        const gridMinor = style.getPropertyValue('--grid-minor').trim();
        const gridAxes = style.getPropertyValue('--grid-axes').trim();
        const graphStroke = style.getPropertyValue('--graph-stroke').trim();
        const accentColor = style.getPropertyValue('--accent').trim();

        // 2. Draw Grid Lines
        const interval = this.getGridInterval();
        const minMath = this.toMathCoords(0, height);
        const maxMath = this.toMathCoords(width, 0);

        // Calculate start/end grids
        const xStart = Math.floor(minMath.x / interval) * interval;
        const xEnd = Math.ceil(maxMath.x / interval) * interval;
        const yStart = Math.floor(minMath.y / interval) * interval;
        const yEnd = Math.ceil(maxMath.y / interval) * interval;

        // Minor grid draws inside major intervals (5 divisions)
        const minorInterval = interval / 5;
        
        // Draw Minor Grid
        this.ctx.lineWidth = 0.5;
        this.ctx.strokeStyle = gridMinor;
        
        this.ctx.beginPath();
        for (let x = xStart; x <= xEnd; x += minorInterval) {
            const screen = this.toScreenCoords(x, 0);
            this.ctx.moveTo(screen.x, 0);
            this.ctx.lineTo(screen.x, height);
        }
        for (let y = yStart; y <= yEnd; y += minorInterval) {
            const screen = this.toScreenCoords(0, y);
            this.ctx.moveTo(0, screen.y);
            this.ctx.lineTo(width, screen.y);
        }
        this.ctx.stroke();

        // Draw Major Grid
        this.ctx.lineWidth = 1;
        this.ctx.strokeStyle = gridMajor;
        
        this.ctx.beginPath();
        for (let x = xStart; x <= xEnd; x += interval) {
            const screen = this.toScreenCoords(x, 0);
            this.ctx.moveTo(screen.x, 0);
            this.ctx.lineTo(screen.x, height);
        }
        for (let y = yStart; y <= yEnd; y += interval) {
            const screen = this.toScreenCoords(0, y);
            this.ctx.moveTo(0, screen.y);
            this.ctx.lineTo(width, screen.y);
        }
        this.ctx.stroke();

        // 3. Draw Cartesian Axes (X & Y)
        this.ctx.lineWidth = 2;
        this.ctx.strokeStyle = gridAxes;
        this.ctx.beginPath();
        
        // X-Axis
        if (this.centerY >= 0 && this.centerY <= height) {
            this.ctx.moveTo(0, this.centerY);
            this.ctx.lineTo(width, this.centerY);
        }
        // Y-Axis
        if (this.centerX >= 0 && this.centerX <= width) {
            this.ctx.moveTo(this.centerX, 0);
            this.ctx.lineTo(this.centerX, height);
        }
        this.ctx.stroke();

        // 4. Draw Numeric Labels along Axes
        this.ctx.font = '10px "Source Code Pro", monospace';
        this.ctx.fillStyle = textMuted;
        this.ctx.textAlign = 'center';
        this.ctx.textBaseline = 'top';

        const labelOffset = 6;
        
        // Numeric values X
        for (let x = xStart; x <= xEnd; x += interval) {
            if (x === 0) continue; // Skip zero intersection
            const screen = this.toScreenCoords(x, 0);
            let labelY = this.centerY + labelOffset;
            
            // Constrain label on viewport edges if axis goes offscreen
            if (labelY < labelOffset) labelY = labelOffset;
            if (labelY > height - 16) labelY = height - 16;
            
            // Limit precision
            const cleanNum = parseFloat(x.toFixed(10)).toString();
            this.ctx.fillText(cleanNum, screen.x, labelY);
        }

        // Numeric values Y
        this.ctx.textAlign = 'right';
        this.ctx.textBaseline = 'middle';
        for (let y = yStart; y <= yEnd; y += interval) {
            if (y === 0) continue;
            const screen = this.toScreenCoords(0, y);
            let labelX = this.centerX - labelOffset;
            
            if (labelX < 32) {
                labelX = 32;
                this.ctx.textAlign = 'left';
            } else {
                this.ctx.textAlign = 'right';
            }
            if (labelX > width - labelOffset) labelX = width - labelOffset;

            const cleanNum = parseFloat(y.toFixed(10)).toString();
            this.ctx.fillText(cleanNum, labelX, screen.y);
        }

        // 5. Draw the Compiled Function Curve
        if (this.compiledQueue) {
            this.ctx.lineWidth = 3;
            this.ctx.strokeStyle = graphStroke;
            this.ctx.beginPath();
            
            let firstPoint = true;
            
            // Loop screen pixels horizontally to draw high fidelity continuous curve
            for (let screenX = 0; screenX <= width; screenX += 1) {
                const mathX = (screenX - this.centerX) / this.scale;
                
                try {
                    const mathY = evaluatePostfix(this.compiledQueue, mathX);
                    
                    if (isNaN(mathY) || !isFinite(mathY)) {
                        firstPoint = true; // Break line path for asymptotes/undefined regions (like 1/x)
                        continue;
                    }
                    
                    const screenPos = this.toScreenCoords(mathX, mathY);
                    
                    // Prevent crazy out-of-bounds painting drawing errors
                    if (screenPos.y < -1000 || screenPos.y > height + 1000) {
                        firstPoint = true;
                        continue;
                    }
                    
                    if (firstPoint) {
                        this.ctx.moveTo(screenPos.x, screenPos.y);
                        firstPoint = false;
                    } else {
                        this.ctx.lineTo(screenPos.x, screenPos.y);
                    }
                } catch {
                    firstPoint = true;
                }
            }
            this.ctx.stroke();
        }

        // 6. Draw Coordinate Crosshairs & Intersect Tracking on Hover
        if (this.hovering && !this.isDragging) {
            const currentMath = this.toMathCoords(this.mouseX, this.mouseY);
            
            // Standard vertical tracking line
            this.ctx.lineWidth = 0.5;
            this.ctx.strokeStyle = gridMinor;
            this.ctx.setLineDash([4, 4]);
            this.ctx.beginPath();
            this.ctx.moveTo(this.mouseX, 0);
            this.ctx.lineTo(this.mouseX, height);
            this.ctx.moveTo(0, this.mouseY);
            this.ctx.lineTo(width, this.mouseY);
            this.ctx.stroke();
            this.ctx.setLineDash([]); // Restore normal path line drawing

            let readoutText = `x: ${currentMath.x.toFixed(3)}, y: ${currentMath.y.toFixed(3)}`;

            // If we have an active function, snap coordinates to the curve
            if (this.compiledQueue) {
                try {
                    const curveMathY = evaluatePostfix(this.compiledQueue, currentMath.x);
                    if (!isNaN(curveMathY) && isFinite(curveMathY)) {
                        const snapScreen = this.toScreenCoords(currentMath.x, curveMathY);
                        
                        // Draw snap indicator dot
                        this.ctx.fillStyle = accentColor;
                        this.ctx.beginPath();
                        this.ctx.arc(snapScreen.x, snapScreen.y, 5, 0, 2 * Math.PI);
                        this.ctx.fill();
                        this.ctx.strokeStyle = textPrimary;
                        this.ctx.lineWidth = 1;
                        this.ctx.stroke();

                        readoutText = `Curve f(x):  x = ${currentMath.x.toFixed(3)},  y = ${curveMathY.toFixed(3)}`;
                    }
                } catch {
                    // Ignore math faults during hover calculations
                }
            }

            // Update DOM coordinates indicator text
            this.readout.innerText = readoutText;
        } else {
            // Default readout when cursor is not active
            this.readout.innerText = `Drag to pan, Scroll to zoom`;
        }

        this.ctx.restore();
    }
}
