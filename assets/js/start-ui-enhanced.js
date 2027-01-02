// ================================================================
// ENHANCED START UI
// ================================================================
// Replaces static START sequence with actionable, data-driven UI
// Integrates with START sequence report and synapse visualization
// ================================================================

// Import bootstrap session functions from window object
// (bootstrapSession.js uses IIFE pattern, not ES6 exports)

console.log('%c🎨 Enhanced START UI - Loading', 'color:#0f8; font-weight:bold;');

// ================================================================
// ENHANCED START MODAL
// ================================================================

class EnhancedStartUI {
  constructor() {
    this.isOpen = false;
    this.currentData = null;
  }

  /**
   * Open the enhanced START modal
   */
  async open() {
    if (this.isOpen) {
      return;
    }

    this.isOpen = true;

    // Show loading state first
    this.showLoadingState();

    // Setup event listeners for ESC and backdrop click
    this.setupEventListeners();

    try {
      // Fetch fresh data
      const data = await window.getStartSequenceData(true);
      this.currentData = data;

      // Render the enhanced UI
      await this.render(data);

      // Apply synapse highlights
      if (window.applyStartHighlights) {
        await window.applyStartHighlights();
      }

    } catch (error) {
      console.error('Failed to load START data:', error);
      this.showErrorState(error);
    }
  }

  /**
   * Show loading state
   */
  showLoadingState() {
    const modal = document.getElementById('start-modal');
    const backdrop = document.getElementById('start-modal-backdrop');
    const container = document.getElementById('start-options-container');

    if (!modal || !backdrop || !container) {
      console.error('START modal elements not found');
      return;
    }

    // Show modal
    modal.style.display = 'block';
    backdrop.style.display = 'block';
    
    setTimeout(() => {
      modal.style.opacity = '1';
      backdrop.style.opacity = '1';
    }, 10);

    // Show minimal loading content (no "Analyzing Your Network" screen)
    container.innerHTML = `
      <div style="text-align: center; padding: 3rem 2rem; color: rgba(255,255,255,0.6);">
        <div class="loading-dots" style="display: flex; justify-content: center; gap: 0.5rem;">
          <div style="width: 12px; height: 12px; background: #00e0ff; border-radius: 50%; animation: bounce 1.4s ease-in-out infinite both;"></div>
          <div style="width: 12px; height: 12px; background: #00e0ff; border-radius: 50%; animation: bounce 1.4s ease-in-out 0.16s infinite both;"></div>
          <div style="width: 12px; height: 12px; background: #00e0ff; border-radius: 50%; animation: bounce 1.4s ease-in-out 0.32s infinite both;"></div>
        </div>
      </div>
    `;
  }

  /**
   * Show error state
   */
  showErrorState(error) {
    const container = document.getElementById('start-options-container');
    if (!container) return;

    container.innerHTML = `
      <div style="text-align: center; padding: 3rem 2rem; color: rgba(255,107,107,0.8);">
        <div style="font-size: 3rem; margin-bottom: 1rem;">⚠️</div>
        <h3 style="margin-bottom: 0.5rem;">Unable to Load Data</h3>
        <p style="margin-bottom: 1.5rem; color: rgba(255,255,255,0.6);">
          ${error.message || 'Something went wrong'}
        </p>
        <button onclick="window.EnhancedStartUI.open()" style="
          background: linear-gradient(135deg, #00e0ff, #0080ff);
          border: none;
          border-radius: 8px;
          color: #000;
          padding: 0.75rem 1.5rem;
          font-weight: 600;
          cursor: pointer;
        ">
          Try Again
        </button>
      </div>
    `;
  }

  /**
   * Wait for a module to be ready and render
   */
  async waitForModuleAndRender(data, moduleName, maxWaitMs = 2000) {
    const startTime = Date.now();
    const pollInterval = 100;
    
    while (Date.now() - startTime < maxWaitMs) {
      if (window[moduleName] && typeof window[moduleName].render === 'function') {
        console.log(`✅ ${moduleName} ready after ${Date.now() - startTime}ms`);
        return await window[moduleName].render(data);
      }
      await new Promise(resolve => setTimeout(resolve, pollInterval));
    }
    
    console.error(`❌ ${moduleName} not ready after ${maxWaitMs}ms`);
    return this.renderFallback(moduleName);
  }

  /**
   * Render fallback UI when module isn't ready
   */
  renderFallback(moduleName) {
    return `
      <div style="text-align: center; padding: 3rem 2rem; color: rgba(255,255,255,0.6);">
        <div style="font-size: 3rem; margin-bottom: 1rem;">⏳</div>
        <h3 style="color: #00e0ff; margin-bottom: 0.5rem;">Loading START...</h3>
        <p style="margin-bottom: 1.5rem;">
          ${moduleName} is initializing
        </p>
        <button onclick="window.EnhancedStartUI.open()" style="
          background: linear-gradient(135deg, #00e0ff, #0080ff);
          border: none;
          border-radius: 8px;
          color: #000;
          padding: 0.75rem 1.5rem;
          font-weight: 600;
          cursor: pointer;
        ">
          Retry
        </button>
      </div>
    `;
  }

  /**
   * Render the enhanced START UI
   */
  async render(data) {
    const container = document.getElementById('start-options-container');
    if (!container) return;

    // Check if user is new (needs onboarding) or existing (gets daily digest)
    const isNewUser = data.is_new_user || !data.profile?.onboarding_completed;

    let contentHTML = '';

    if (isNewUser) {
      // Show onboarding flow with safety check
      if (window.StartOnboarding && typeof window.StartOnboarding.render === 'function') {
        contentHTML = await window.StartOnboarding.render(data);
      } else {
        console.warn('⚠️ StartOnboarding not ready');
        contentHTML = await this.renderFallback('onboarding');
      }
    } else {
      // Show daily digest with safety check and retry logic
      if (window.StartDailyDigest && typeof window.StartDailyDigest.render === 'function') {
        contentHTML = await window.StartDailyDigest.render(data);
      } else {
        console.warn('⚠️ StartDailyDigest not ready, attempting retry...');
        contentHTML = await this.waitForModuleAndRender(data, 'StartDailyDigest', 2000);
      }
    }

    container.innerHTML = `
      <style>
        /* Responsive START UI Styles */
        @media (max-width: 768px) {
          #start-modal {
            width: 95vw !important;
            max-width: 95vw !important;
            padding: 1rem !important;
            max-height: 90vh !important;
            overflow-y: auto !important;
          }

          #start-options-container {
            padding: 0.5rem !important;
          }

          #start-options-container h2 {
            font-size: 1.4rem !important;
          }

          #start-options-container h3 {
            font-size: 1.1rem !important;
          }

          #start-options-container p {
            font-size: 0.9rem !important;
          }

          .onboarding-progress {
            padding: 0 !important;
          }

          .progress-step span {
            font-size: 0.65rem !important;
          }
        }

        @media (max-width: 480px) {
          #start-modal {
            width: 100vw !important;
            max-width: 100vw !important;
            height: 100vh !important;
            max-height: 100vh !important;
            border-radius: 0 !important;
            padding: 0.75rem !important;
          }

          .progress-step span {
            display: none; /* Hide labels on very small screens */
          }
        }
      </style>
      ${contentHTML}
    `;

    // Wire up event handlers
    this.wireEventHandlers();
  }

  /**
   * Render header section
   */
  renderHeader(data) {
    const profile = data.profile || {};
    const momentum = data.momentum || {};

    return `
      <div style="text-align: center; margin-bottom: 2rem;">
        <div style="font-size: 2.5rem; margin-bottom: 0.5rem;">👋</div>
        <h2 style="color: #00e0ff; margin: 0 0 0.5rem 0; font-size: 1.8rem;">
          Welcome back, ${profile.name || 'there'}!
        </h2>
        <p style="color: rgba(255,255,255,0.7); margin: 0; font-size: 1rem;">
          ${momentum.streak?.current > 0 
            ? `🔥 ${momentum.streak.current}-day streak! ` 
            : ''}
          Here's what's happening in your network
        </p>
      </div>
    `;
  }

  /**
   * Render report panel
   */
  renderReport(summary) {
    return `
      <div style="
        background: linear-gradient(135deg, rgba(0,224,255,0.1), rgba(0,128,255,0.05));
        border: 2px solid rgba(0,224,255,0.3);
        border-radius: 16px;
        padding: 1.5rem;
        margin-bottom: 2rem;
      ">
        <h3 style="color: #00e0ff; margin: 0 0 1rem 0; font-size: 1.2rem; text-align: center;">
          📊 Your Network Status
        </h3>
        <div class="start-report-grid" style="
          display: grid;
          grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
          gap: 1rem;
        ">
          ${this.renderStatCard('People', summary.people, 'users', '#00e0ff')}
          ${this.renderStatCard('Themes', summary.themes_interested, 'bullseye', '#ffaa00')}
          ${this.renderStatCard('Organizations', summary.organizations_followed, 'building', '#a855f7')}
          ${this.renderStatCard('Connections', summary.connections_accepted, 'link', '#00ff88')}
        </div>
      </div>
      
      <style>
        @media (max-width: 768px) {
          .start-report-grid {
            grid-template-columns: repeat(2, 1fr) !important;
          }
        }
        @media (max-width: 480px) {
          .start-report-grid {
            grid-template-columns: 1fr !important;
          }
        }
      </style>
    `;
  }

  /**
   * Render a stat card
   */
  renderStatCard(label, value, icon, color) {
    return `
      <div style="
        background: rgba(0,0,0,0.3);
        border: 1px solid ${color}40;
        border-radius: 12px;
        padding: 1rem;
        text-align: center;
      ">
        <i class="fas fa-${icon}" style="color: ${color}; font-size: 1.5rem; margin-bottom: 0.5rem;"></i>
        <div style="color: #fff; font-size: 1.8rem; font-weight: 700; margin-bottom: 0.25rem;">
          ${value}
        </div>
        <div style="color: rgba(255,255,255,0.6); font-size: 0.85rem;">
          ${label}
        </div>
      </div>
    `;
  }

  /**
   * Render insights section
   */
  renderInsights(insights) {
    if (!insights || insights.length === 0) {
      return `
        <div style="text-align: center; padding: 2rem; color: rgba(255,255,255,0.5);">
          <div style="font-size: 2rem; margin-bottom: 1rem;">✨</div>
          <p>You're all caught up! No urgent actions right now.</p>
          <p style="font-size: 0.9rem;">Check back later for new opportunities.</p>
        </div>
      `;
    }

    return `
      <div style="margin-bottom: 2rem;">
        <h3 style="color: #00e0ff; margin: 0 0 1rem 0; font-size: 1.2rem;">
          🎯 Recommended Actions
        </h3>
        <div style="display: flex; flex-direction: column; gap: 1rem;">
          ${insights.map(insight => this.renderInsightCard(insight)).join('')}
        </div>
      </div>
    `;
  }

  /**
   * Render a single insight card
   */
  renderInsightCard(insight) {
    const priorityColors = {
      high: '#ff6b6b',
      medium: '#ffaa00',
      low: '#00e0ff'
    };

    const color = insight.color || priorityColors[insight.priority] || '#00e0ff';
    const dataAttr = insight.data ? `data-insight-data='${JSON.stringify(insight.data)}'` : '';

    return `
      <div class="insight-card" 
           data-handler="${insight.handler || ''}" 
           ${dataAttr}
           style="
        background: linear-gradient(135deg, ${color}15, rgba(0,0,0,0.1));
        border: 2px solid ${color}40;
        border-radius: 12px;
        padding: 1.25rem;
        cursor: ${insight.handler ? 'pointer' : 'default'};
        transition: all 0.3s ease;
      " ${insight.handler ? `onclick="event.stopPropagation(); window.EnhancedStartUI.handleAction('${insight.handler}', event)"` : ''}>
        <div class="insight-card-content" style="display: flex; align-items: start; gap: 1rem;">
          <div class="insight-icon" style="
            width: 48px;
            height: 48px;
            background: ${color}20;
            border: 2px solid ${color}60;
            border-radius: 12px;
            display: flex;
            align-items: center;
            justify-content: center;
            flex-shrink: 0;
          ">
            <i class="fas fa-${insight.icon}" style="color: ${color}; font-size: 1.5rem;"></i>
          </div>
          <div style="flex: 1; min-width: 0;">
            <div style="color: #fff; font-size: 1.1rem; font-weight: 600; margin-bottom: 0.25rem; word-wrap: break-word;">
              ${insight.message}
            </div>
            ${insight.detail ? `
              <div style="color: rgba(255,255,255,0.6); font-size: 0.9rem; margin-bottom: 0.75rem; word-wrap: break-word;">
                ${insight.detail}
              </div>
            ` : ''}
            ${insight.action ? `
              <div class="insight-action-btn" style="
                display: inline-block;
                background: ${color};
                color: #000;
                padding: 0.5rem 1rem;
                border-radius: 8px;
                font-size: 0.9rem;
                font-weight: 600;
              ">
                ${insight.action} →
              </div>
            ` : ''}
          </div>
        </div>
      </div>
      
      <style>
        @media (max-width: 768px) {
          .insight-card {
            padding: 1rem !important;
          }
          .insight-card-content {
            flex-direction: column !important;
            align-items: center !important;
            text-align: center !important;
          }
          .insight-icon {
            margin-bottom: 0.5rem;
          }
          .insight-action-btn {
            width: 100%;
            text-align: center;
          }
        }
        
        @keyframes slideInRight {
          from {
            transform: translateX(400px);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
        
        @keyframes slideOutRight {
          from {
            transform: translateX(0);
            opacity: 1;
          }
          to {
            transform: translateX(400px);
            opacity: 0;
          }
        }
      </style>
    `;
  }

  /**
   * Wire up event handlers
   */
  wireEventHandlers() {
    // Add hover effects to insight cards
    document.querySelectorAll('.insight-card[data-handler]').forEach(card => {
      card.addEventListener('mouseenter', (e) => {
        e.currentTarget.style.transform = 'translateY(-4px)';
        e.currentTarget.style.boxShadow = '0 8px 25px rgba(0,224,255,0.3)';
      });

      card.addEventListener('mouseleave', (e) => {
        e.currentTarget.style.transform = 'translateY(0)';
        e.currentTarget.style.boxShadow = 'none';
      });
    });
  }

  /**
   * Handle action button clicks
   */
  handleAction(handler, event) {
    // Stop event propagation to prevent triggering other clicks
    if (event) {
      event.stopPropagation();
      event.preventDefault();
    }
    
    // Get the insight data if available
    const insightCard = event?.currentTarget;
    const insightData = insightCard?.dataset?.insightData 
      ? JSON.parse(insightCard.dataset.insightData) 
      : {};
    
    // Close modal first
    this.close();

    // Execute handler after modal closes
    setTimeout(() => {
      const handlers = {
        openConnectionRequests: () => {
          // The requests are listed in Inbox, answered in place.
          if (window.InboxReplies?.openRequests) {
            window.InboxReplies.openRequests();
          } else if (typeof window.toggleConnectionsPanel === 'function') {
            window.toggleConnectionsPanel();
          } else {
            // Fallback: Filter synapse to show only people with pending requests
            if (window.filterByNodeType) {
              window.filterByNodeType('person');
            }
            this.showToast('Connection requests panel not available. Showing people in network.', 'info');
          }
        },
        openMessaging: () => {
          if (window.openMessagesModal) {
            window.openMessagesModal();
          } else if (window.openMessagingModal) {
            window.openMessagingModal();
          } else {
            this.showToast('Messaging feature coming soon!', 'info');
          }
        },
        openProjectBids: () => {
          // Open projects modal
          if (window.openProjectsModal) {
            window.openProjectsModal();
          } else {
            this.showToast('Projects feature coming soon!', 'info');
          }
        },
        openSkillMatchedProjects: () => {
          if (window.openProjectsModal) {
            window.openProjectsModal();
          } else {
            this.showToast('Projects feature coming soon!', 'info');
          }
        },
        openThemes: () => {
          const themeCount = insightData.themeCount || 0;
          
          // If no themes, show helpful message
          if (themeCount === 0) {
            this.showToast('No active themes yet. Themes will appear here when created by admins or community leaders.', 'info');
            return;
          }
          
          // Themes use the unified network filter; there is no separate
          // circle/cards visualization to switch into.
          const themesBtn = document.querySelector('[data-category="themes"]');
          if (themesBtn) {
            themesBtn.click();
          } else if (window.Synapse?.filterByType) {
            window.Synapse.filterByType('theme');
          } else if (window.filterByNodeType) {
            window.filterByNodeType('theme');
          } else {
            this.showToast('Please click the "Themes" button to view active themes', 'info');
          }
        }
      };

      const handlerFn = handlers[handler];
      if (handlerFn) {
        try {
          handlerFn();
        } catch (error) {
          console.error('Error executing handler:', error);
          this.showToast('Something went wrong. Please try again.', 'error');
        }
      } else {
        console.warn('Unknown handler:', handler);
        this.showToast('This feature is not yet available', 'info');
      }
    }, 300);
  }

  /**
   * Show toast notification
   */
  showToast(message, type = 'info') {
    const colors = {
      info: '#00e0ff',
      success: '#00ff88',
      warning: '#ffaa00',
      error: '#ff6b6b'
    };

    const color = colors[type] || colors.info;

    const toast = document.createElement('div');
    toast.style.cssText = `
      position: fixed;
      top: 20px;
      right: 20px;
      background: linear-gradient(135deg, ${color}20, rgba(0,0,0,0.9));
      border: 2px solid ${color}60;
      border-radius: 12px;
      padding: 1rem 1.5rem;
      color: #fff;
      font-size: 0.95rem;
      font-weight: 500;
      max-width: 400px;
      z-index: 100000;
      box-shadow: 0 8px 25px rgba(0,0,0,0.5);
      animation: slideInRight 0.3s ease;
    `;
    toast.textContent = message;

    document.body.appendChild(toast);

    setTimeout(() => {
      toast.style.animation = 'slideOutRight 0.3s ease';
      setTimeout(() => {
        document.body.removeChild(toast);
      }, 300);
    }, 4000);
  }

  /**
   * Close the modal
   */
  close() {
    const modal = document.getElementById('start-modal');
    const backdrop = document.getElementById('start-modal-backdrop');

    if (modal) {
      modal.style.opacity = '0';
      setTimeout(() => {
        modal.style.display = 'none';
      }, 300);
    }

    if (backdrop) {
      backdrop.style.opacity = '0';
      setTimeout(() => {
        backdrop.style.display = 'none';
      }, 300);
    }

    this.isOpen = false;
  }

  /**
   * Setup event listeners for modal
   */
  setupEventListeners() {
    // ESC key to close
    const escapeHandler = (e) => {
      if (e.key === 'Escape' && this.isOpen) {
        this.close();
      }
    };

    // Remove old listener if it exists
    if (this.escapeHandler) {
      document.removeEventListener('keydown', this.escapeHandler);
    }

    this.escapeHandler = escapeHandler;
    document.addEventListener('keydown', this.escapeHandler);

    // Backdrop click to close
    const backdrop = document.getElementById('start-modal-backdrop');
    if (backdrop) {
      // Remove old listener
      if (this.backdropClickHandler) {
        backdrop.removeEventListener('click', this.backdropClickHandler);
      }

      this.backdropClickHandler = (e) => {
        if (e.target === backdrop) {
          this.close();
        }
      };

      backdrop.addEventListener('click', this.backdropClickHandler);
    }
  }
}

// ================================================================
// GLOBAL INSTANCE
// ================================================================

window.EnhancedStartUI = new EnhancedStartUI();

// ================================================================
// INTEGRATION WITH EXISTING START BUTTON
// ================================================================

// Override existing START button handler
document.addEventListener('DOMContentLoaded', () => {
  const startButton = document.getElementById('btn-start-center');
  
  if (startButton) {
    // Remove old handlers
    const newButton = startButton.cloneNode(true);
    startButton.parentNode.replaceChild(newButton, startButton);
    
    // Add new handler
    newButton.addEventListener('click', () => {
      console.log('🚀 START button clicked - opening enhanced UI');
      window.EnhancedStartUI.open();
    });
    
    console.log('✅ START button integrated with enhanced UI');
  }
});

console.log('✅ Enhanced START UI ready');
