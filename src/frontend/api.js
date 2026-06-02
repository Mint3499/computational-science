/* InfinityCalc - API client communication layer */

// Determine API Base dynamically:
// If hosted on port 5000, we use relative endpoints. If running via local filesystem file://
// or another server, we default to the explicit localhost backend.
const API_BASE = (window.location.protocol === 'file:' || !window.location.origin.includes(':5000'))
    ? 'http://localhost:5000'
    : '';

/**
 * Helper to fetch with JWT authorization headers automatically attached
 */
async function apiFetch(endpoint, options = {}) {
    const token = localStorage.getItem('calc_token');
    
    // Set headers
    const headers = {
        'Content-Type': 'application/json',
        ...(options.headers || {})
    };
    
    if (token) {
        headers['Authorization'] = `Bearer ${token}`;
    }
    
    const response = await fetch(`${API_BASE}${endpoint}`, {
        ...options,
        headers
    });
    
    const data = await response.json();
    if (!response.ok) {
        throw new Error(data.error || 'Request failed.');
    }
    
    return data;
}

export const API = {
    /**
     * Register a new user
     */
    async register(username, password) {
        return apiFetch('/api/auth/register', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
    },

    /**
     * Log in a user and persist credentials in localStorage
     */
    async login(username, password) {
        const data = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: JSON.stringify({ username, password })
        });
        
        if (data.token) {
            localStorage.setItem('calc_token', data.token);
            localStorage.setItem('calc_username', data.username);
        }
        
        return data;
    },

    /**
     * Clear local session details
     */
    logout() {
        localStorage.removeItem('calc_token');
        localStorage.removeItem('calc_username');
    },

    /**
     * Check if a user is currently logged in locally
     */
    isAuthenticated() {
        return !!localStorage.getItem('calc_token');
    },

    /**
     * Get the active username
     */
    getUsername() {
        return localStorage.getItem('calc_username') || '';
    },

    /**
     * Dispatch expression to server side engine for evaluation
     * @param {string} expression - The math string e.g., "sin(pi/2)*10"
     * @param {boolean} isGraph - True if it's a graphing function plot request
     */
    async calculate(expression, isGraph = false) {
        return apiFetch('/api/calculations', {
            method: 'POST',
            body: JSON.stringify({ expression, isGraph })
        });
    },

    /**
     * Fetch user's historical calculations
     */
    async getHistory() {
        return apiFetch('/api/calculations/history', {
            method: 'GET'
        });
    },

    /**
     * Clear all history records for the authenticated user
     */
    async clearHistory() {
        return apiFetch('/api/calculations/history', {
            method: 'DELETE'
        });
    }
};
