// app.js - Complete fixed version
document.addEventListener('DOMContentLoaded', async () => {
  // First, set up socket connection
  const socket = io({
    auth: {
      token: getCookie('token')
    },
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000
  });
  
  // DOM elements
  const logArea = document.getElementById('logArea');
  const activeClientCount = document.getElementById('activeClientCount');
  const connectionList = document.getElementById('connectionList');
  const connectionTemplate = document.getElementById('connectionTemplate');
  const addConnectionBtn = document.getElementById('addConnectionBtn');
  const userInfoDisplay = document.getElementById('userInfo');
  const logoutBtn = document.getElementById('logoutBtn');
  
  // State variables
  let isCreatingConnection = false;
  let currentUser = null;
  const connections = {};

  // ---------------
  // UTILITY FUNCTIONS
  // ---------------
  
  // Get cookie by name
  function getCookie(name) {
    const match = document.cookie.match(new RegExp('(^| )' + name + '=([^;]+)'));
    return match ? match[2] : null;
  }

  // Add ripple effect to buttons
  function addRippleEffect(button) {
    if (!button) return;
    
    button.addEventListener('click', function(e) {
      const rect = this.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      
      const ripple = document.createElement('span');
      ripple.style.cssText = `
        position: absolute;
        background: rgba(255, 255, 255, 0.7);
        border-radius: 50%;
        pointer-events: none;
        width: 100px;
        height: 100px;
        left: ${x - 50}px;
        top: ${y - 50}px;
        transform: scale(0);
        opacity: 1;
      `;
      
      this.style.position = 'relative';
      this.style.overflow = 'hidden';
      this.appendChild(ripple);
      
      setTimeout(() => {
        ripple.style.transform = 'scale(4)';
        ripple.style.opacity = '0';
        setTimeout(() => {
          ripple.remove();
        }, 600);
      }, 10);
    });
  }
  console.log = (function(originalConsoleLog) {
    return function(text) {
      const timestamp = new Date().toISOString();
      originalConsoleLog.apply(console, [`[${timestamp}]`, ...arguments]);
    };
  })(console.log);
  // Force logout function - this will definitely log the user out
  function forceLogout() {
    // 1. Clear all cookies
    document.cookie.split(';').forEach(function(c) {
      document.cookie = c.trim().split('=')[0] + '=;' + 'expires=Thu, 01 Jan 1970 00:00:00 UTC;path=/;';
    });

    // 2. Clear localStorage if you're using it
    localStorage.clear();

    // 3. Clear sessionStorage
    sessionStorage.clear();

    // 4. Redirect with no-cache parameters
    window.location.href = '/?logout=true&nocache=' + new Date().getTime();
  }

  // Function to update UI based on bot status
  function updateStatusUI(sessionId, active) {
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    if (!card) return;
    
    const statusIndicator = card.querySelector('.status-indicator');
    const statusText = card.querySelector('.status-text');
    const startBtn = card.querySelector('.start-btn');
    const stopBtn = card.querySelector('.stop-btn');
    
    if (active) {
      statusIndicator.classList.remove('inactive');
      statusIndicator.classList.add('active');
      statusText.textContent = 'Translator is active';
      statusText.className = 'status-text font-medium text-whatsapp-dark';
      startBtn.disabled = true;
      stopBtn.disabled = false;
      startBtn.classList.add('opacity-50', 'cursor-not-allowed');
      stopBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    } else {
      statusIndicator.classList.remove('active');
      statusIndicator.classList.add('inactive');
      statusText.textContent = 'הבוט כבוי';
      statusText.className = 'status-text font-medium text-gray-600';
      startBtn.disabled = false;
      stopBtn.disabled = true;
      startBtn.classList.remove('opacity-50', 'cursor-not-allowed');
      stopBtn.classList.add('opacity-50', 'cursor-not-allowed');
    }
  }

  // Function to show notification with animated entrance
  function showNotification(sessionId, message, type) {
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    if (!card) return;
    
    const notificationArea = card.querySelector('.notification-area');
    
    notificationArea.textContent = message;
    notificationArea.classList.remove('hidden', 'success', 'error');
    notificationArea.classList.add(type);
    notificationArea.style.transform = 'translateY(10px)';
    notificationArea.style.opacity = '0';
    
    setTimeout(() => {
      notificationArea.style.transition = 'all 0.3s ease';
      notificationArea.style.transform = 'translateY(0)';
      notificationArea.style.opacity = '1';
      
      setTimeout(() => {
        notificationArea.style.transition = 'all 0.3s ease';
        notificationArea.style.transform = 'translateY(-10px)';
        notificationArea.style.opacity = '0';
        
        setTimeout(() => {
          notificationArea.classList.add('hidden');
        }, 300);
      }, 4700);
    }, 10);
  }

  // Function to add log entry with animation
  function addLogEntry(message, type = 'info', sessionId = null) {
    if (!logArea) return; // Exit if logArea doesn't exist
    
    const now = new Date();
    const timestamp = now.toLocaleTimeString();
    
    const logEntry = document.createElement('div');
    logEntry.classList.add('log-entry');
    logEntry.style.opacity = '0';
    logEntry.style.transform = 'translateX(-10px)';
    
    let icon;
    switch(type) {
      case 'success':
        icon = '<i class="fas fa-check-circle text-whatsapp-dark"></i>';
        break;
      case 'error':
        icon = '<i class="fas fa-exclamation-circle text-red-600"></i>';
        break;
      case 'warning':
        icon = '<i class="fas fa-exclamation-triangle text-amber-500"></i>';
        break;
      default:
        icon = '<i class="fas fa-info-circle text-blue-600"></i>';
    }
    
    const sessionPrefix = sessionId ? `<span class="font-semibold">[${sessionId}]</span> ` : '';
    
    logEntry.innerHTML = `
      <span class="log-timestamp">[${timestamp}]</span>
      <span class="log-${type}">${icon} ${sessionPrefix}${message}</span>
    `;
    
    // Add to global log
    logArea.appendChild(logEntry);
    
    // Add to connection log if sessionId is provided
    if (sessionId) {
      const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
      if (card) {
        const connectionLog = card.querySelector('.log-container');
        if (connectionLog) {
          connectionLog.classList.remove('hidden');
          
          const connectionLogEntry = logEntry.cloneNode(true);
          connectionLog.appendChild(connectionLogEntry);
          
          setTimeout(() => {
            connectionLogEntry.style.transition = 'all 0.3s ease';
            connectionLogEntry.style.opacity = '1';
            connectionLogEntry.style.transform = 'translateX(0)';
          }, 10);
          
          connectionLog.scrollTop = connectionLog.scrollHeight;
        }
      }
    }
    
    setTimeout(() => {
      logEntry.style.transition = 'all 0.3s ease';
      logEntry.style.opacity = '1';
      logEntry.style.transform = 'translateX(0)';
    }, 10);
    
    logArea.scrollTop = logArea.scrollHeight;
  }

  // Function to display QR code
  function displayQRCode(sessionId, qrDataURL) {
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    if (!card) return;
    
    // Make sure this user can view this QR code
    if (currentUser && card.dataset.userId !== currentUser.id && !currentUser.isAdmin) {
      console.log(`Not displaying QR for session ${sessionId} - not owned by current user`);
      return;
    }
    
    const qrPlaceholder = card.querySelector('.qr-placeholder');
    if (!qrPlaceholder) return;
    
    qrPlaceholder.innerHTML = '';
    const qrContainer = document.createElement('div');
    qrContainer.className = 'flex justify-center items-center flex-col p-2';
    qrContainer.style.opacity = '0';
    
    const qrImage = document.createElement('img');
    qrImage.src = qrDataURL;
    qrImage.alt = 'WhatsApp QR Code';
    qrImage.className = 'mx-auto shadow-lg rounded-lg';
    
    const scanText = document.createElement('p');
    scanText.className = 'text-whatsapp-dark font-medium mt-3';
    scanText.innerHTML = '<i class="fas fa-mobile-alt mr-1"></i> Scan with WhatsApp to connect';
    
    qrContainer.appendChild(qrImage);
    qrContainer.appendChild(scanText);
    qrPlaceholder.appendChild(qrContainer);
    
    setTimeout(() => {
      qrContainer.style.transition = 'opacity 0.5s ease';
      qrContainer.style.opacity = '1';
    }, 10);
    
    addLogEntry('QR code received. Scan with WhatsApp to connect.', 'info', sessionId);
  }

  // Update active client count with animation
  function updateClientCount(count) {
    if (!activeClientCount) return;
    
    const oldValue = activeClientCount.textContent;
    if (oldValue !== count.toString()) {
      activeClientCount.style.transform = 'scale(1.3)';
      activeClientCount.style.color = '#25D366';
      
      setTimeout(() => {
        activeClientCount.textContent = count;
        
        // Update mobile count element if it exists
        const mobileCountElement = document.getElementById('activeClientCountMobile');
        if (mobileCountElement) {
          mobileCountElement.textContent = count;
        }
        
        setTimeout(() => {
          activeClientCount.style.transition = 'all 0.3s ease';
          activeClientCount.style.transform = 'scale(1)';
          activeClientCount.style.color = '';
        }, 50);
      }, 200);
    } else {
      activeClientCount.textContent = count;
      
      // Still update mobile count even if value didn't change
      const mobileCountElement = document.getElementById('activeClientCountMobile');
      if (mobileCountElement) {
        mobileCountElement.textContent = count;
      }
    }
  }

  // Update user info in the UI
  function updateUserInfo(user) {
    console.log("Updating user info:", user);
    
    if (!user) return;
    
    // Store current user
    currentUser = user;
    
    // Update UI elements if they exist
    if (userInfoDisplay) {
      const displayContent = `
        <span class="font-medium">${user.username || 'User'}</span>
        ${user.isAdmin ? '<span class="ml-2 text-xs bg-yellow-500 text-white rounded-full px-2 py-1">Admin</span>' : ''}
      `;
      userInfoDisplay.innerHTML = displayContent;
    }
    
    // Update mobile userInfo if it exists
    const mobileUserInfoDisplay = document.getElementById('mobileUserInfo');
    if (mobileUserInfoDisplay) {
      const displayContent = `
        <span class="font-medium">${user.username || 'User'}</span>
        ${user.isAdmin ? '<span class="ml-2 text-xs bg-yellow-500 text-white rounded-full px-2 py-1">Admin</span>' : ''}
      `;
      mobileUserInfoDisplay.innerHTML = displayContent;
    }
    
    // Update username elements
    const actualUsernameEl = document.getElementById('actualUsername');
    if (actualUsernameEl) {
      actualUsernameEl.textContent = user.username || 'User';
    }
    
    const mobileActualUsernameEl = document.getElementById('mobileActualUsername');
    if (mobileActualUsernameEl) {
      mobileActualUsernameEl.textContent = user.username || 'User';
    }
    
    // Update dropdown info
    const dropdownUserInfoEl = document.getElementById('dropdownUserInfo');
    if (dropdownUserInfoEl) {
      dropdownUserInfoEl.textContent = user.username || 'User';
    }
    
    // Set title based on user role
    document.title = user.isAdmin 
      ? 'WhatsApp Translator - Admin Dashboard' 
      : 'BotifyBiz - בוטים חכמים לווצאפ - My Account';
    
    // Show/hide admin features
    document.querySelectorAll('.admin-only').forEach(el => {
      if (user.isAdmin) {
        el.classList.remove('hidden');
      } else {
        el.classList.add('hidden');
      }
    });
    
    // Update any pending cards that need user ID
    document.querySelectorAll('.connection-card[data-needs-user-update="true"]').forEach(card => {
      card.dataset.userId = user.id;
      card.dataset.needsUserUpdate = "false";
      console.log(`Updated pending card ${card.dataset.sessionId} with userId ${user.id}`);
    });
  }
  // Make this function available globally
  window.updateUserInfo = updateUserInfo;

  // Create a new connection card
  function createConnectionCard(sessionId, active = false, userId = null) {
    // Check if a card with this sessionId already exists
    if (document.querySelector(`.connection-card[data-session-id="${sessionId}"]`)) {
      console.log(`Connection card for ${sessionId} already exists, skipping creation`);
      return null;
    }
    
    console.log("Creating card with userId:", userId, "currentUser:", currentUser);
    
    // Clone the template
    const template = connectionTemplate.content.cloneNode(true);
    const card = template.querySelector('.connection-card');
    
    // Set session ID
    card.dataset.sessionId = sessionId;
    
    // Handle user ID assignment 
    if (userId) {
      card.dataset.userId = userId;
      console.log(`Set card userId to ${userId} from parameter`);
    } else if (currentUser && currentUser.id) {
      card.dataset.userId = currentUser.id;
      console.log(`Set card userId to ${currentUser.id} from currentUser`);
    } else {
      // If we don't have a userId yet, mark it for update later
      console.log(`No userId available for card ${sessionId}, marking as pending`);
      card.dataset.userId = "pending";
      card.dataset.needsUserUpdate = "true";
    }

    // Name and ID display
    const name = sessionId === 'default' ? 'Default Connection' : 'אנא סרוק את הברקוד לחיבור';
    card.querySelector('.connection-name').textContent = name;
    card.querySelector('.connection-id').textContent = `ID: ${sessionId}`;
    
    // Buttons
    const startBtn = card.querySelector('.start-btn');
    const stopBtn = card.querySelector('.stop-btn');
    const resetBtn = card.querySelector('.reset-btn');
    const deleteBtn = card.querySelector('.delete-btn');
    
    // Set up delete button
    if (deleteBtn) {
      deleteBtn.setAttribute('data-session-id', sessionId);
      
      // Delete event listener
      deleteBtn.addEventListener('click', () => {
        if (confirm(`האם אתה בטוח שברצונך למחוק את החיבור "${name}"?`)) {
          deleteConnection(sessionId);
        }
      });
      
      // Add ripple effect
      addRippleEffect(deleteBtn);
    }
    
    // Add ripple to other buttons
    addRippleEffect(startBtn);
    addRippleEffect(stopBtn);
    addRippleEffect(resetBtn);
    
    // Action listeners
    startBtn.addEventListener('click', () => {
      enableTranslation(sessionId);
    });
    
    stopBtn.addEventListener('click', () => {
      disableTranslation(sessionId);
    });
    
    resetBtn.addEventListener('click', () => {
      resetConnection(sessionId);
    });
    
    // Initial status
    updateStatusUI(sessionId, active);
    
    // Add to page
    connectionList.appendChild(card);
    
    // Remove empty state if it exists
    const emptyState = document.querySelector('.connection-list-empty-state');
    if (emptyState) {
      emptyState.remove();
    }
    
    // Save in cache
    connections[sessionId] = { active, userId: card.dataset.userId };
    
    return card;
  }

  // ---------------
  // API FUNCTIONS
  // ---------------

  // Function to fetch user data
  async function fetchUserData() {
    try {
      const response = await fetch('/api/auth/me');
      if (!response.ok) {
        throw new Error(`HTTP error! Status: ${response.status}`);
      }
      
      const data = await response.json();
      
      if (data.success && data.user) {
        console.log("Successfully loaded user data:", data.user.username);
        return data.user;
      }
      throw new Error('User data not available in response');
    } catch (error) {
      console.error("Error fetching user data:", error);
      return null;
    }
  }

  // Function to add a new connection
  // In your app.js file, modify the addConnection function to rely on the socket event
// Function to add a new connection
async function addConnection() {
  // Prevent multiple rapid executions
  if (window.isAddingConnection) {
    console.log("Ignoring duplicate addConnection call");
    return;
  }
  
  window.isAddingConnection = true;
  setTimeout(() => {
    window.isAddingConnection = false;
  }, 1000); // Lock for 1 second
  
  try {
    // Set creating flag and update button
    isCreatingConnection = true;
    addConnectionBtn.disabled = true;
    addConnectionBtn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i> Creating...';
    
    // Try to ensure we have user data
    if (!currentUser || !currentUser.id) {
      try {
        const userData = await fetchUserData();
        if (userData) {
          updateUserInfo(userData);
        }
      } catch (userError) {
        console.warn("Could not fetch user data before creating connection:", userError);
      }
    }
    
    // Make API request
    const response = await fetch('/api/connections/create', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({})
    });
    
    const data = await response.json();
    
    if (data.success) {
      addLogEntry(`New connection created: ${data.sessionId}`, 'success');
      
      // Only create card if it doesn't already exist
      if (!document.querySelector(`.connection-card[data-session-id="${data.sessionId}"]`)) {
        // Use currentUser.id if available, otherwise will be handled in createConnectionCard
        const userId = currentUser ? currentUser.id : null;
        createConnectionCard(data.sessionId, false, userId);
        updateAddConnectionButtonState();

      } else {
        console.log(`Connection card for ${data.sessionId} already exists`);
      }
    } else {
      addLogEntry(`Failed to create connection: ${data.message}`, 'error');
    }
  } catch (error) {
    addLogEntry(`Error creating connection: ${error.message}`, 'error');
  } finally {
    // Reset button state and flag
    isCreatingConnection = false;
    addConnectionBtn.disabled = false;
    addConnectionBtn.innerHTML = '<i class="fas fa-plus mr-2"></i> הוסף חיבור חדש';
  }
}
// Add this function to your code
function updateAddConnectionButtonState() {
  if (!addConnectionBtn || !currentUser) return;
  
  // If user is admin, always allow creating connections
  if (currentUser.isAdmin) {
    addConnectionBtn.disabled = false;
    addConnectionBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    return;
  }
  
  // For regular users, check if they already have a connection
  const connectionCount = document.querySelectorAll('.connection-card').length;
  
  if (connectionCount > 0) {
    // Disable button if user already has a connection
    addConnectionBtn.disabled = true;
    addConnectionBtn.classList.add('opacity-50', 'cursor-not-allowed');
    addConnectionBtn.title = 'You already have an active connection';
  } else {
    // Enable button if user has no connections
    addConnectionBtn.disabled = false;
    addConnectionBtn.classList.remove('opacity-50', 'cursor-not-allowed');
    addConnectionBtn.title = 'Create a new WhatsApp connection';
  }
}
  // Function to enable translation
  async function enableTranslation(sessionId) {
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    if (!card) return;
    
    addLogEntry(`Enabling translator...`, 'info', sessionId);
    
    try {
      const response = await fetch(`/api/connections/${sessionId}/start`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      const data = await response.json();
      
      if (data.success) {
        addLogEntry(`Translator enabled successfully`, 'success', sessionId);
        showNotification(sessionId, 'Translator enabled successfully', 'success');
      } else {
        addLogEntry(`Failed to enable translator: ${data.message}`, 'error', sessionId);
        showNotification(sessionId, `Failed to enable translator: ${data.message}`, 'error');
      }
    } catch (error) {
      addLogEntry(`Error enabling translator: ${error.message}`, 'error', sessionId);
      showNotification(sessionId, 'Error enabling translator', 'error');
    }
  }

  // Function to disable translation
  async function disableTranslation(sessionId) {
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    if (!card) return;
    
    addLogEntry(`Disabling translator...`, 'info', sessionId);
    
    try {
      const response = await fetch(`/api/connections/${sessionId}/stop`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      const data = await response.json();
      
      if (data.success) {
        addLogEntry(`Translator disabled successfully`, 'success', sessionId);
        showNotification(sessionId, 'Translator disabled successfully', 'success');
      } else {
        addLogEntry(`Failed to disable translator: ${data.message}`, 'error', sessionId);
        showNotification(sessionId, `Failed to disable translator: ${data.message}`, 'error');
      }
    } catch (error) {
      addLogEntry(`Error disabling translator: ${error.message}`, 'error', sessionId);
      showNotification(sessionId, 'Error disabling translator', 'error');
    }
  }

  // Function to reset connection
  async function resetConnection(sessionId) {
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    if (!card) return;
    
    if (!confirm(`Are you sure you want to reset the connection? This will disconnect the current WhatsApp session and require scanning a new QR code.`)) {
      return;
    }
    
    addLogEntry(`Resetting connection...`, 'warning', sessionId);
    
    try {
      const response = await fetch(`/api/connections/${sessionId}/reset`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      const data = await response.json();
      
      if (data.success) {
        addLogEntry(`Connection reset successfully. Ready for new connection.`, 'success', sessionId);
        showNotification(sessionId, 'Connection reset successfully. Click "Enable" to generate a new QR code.', 'success');
        
        // Clear QR code
        const qrPlaceholder = card.querySelector('.qr-placeholder');
        qrPlaceholder.style.transition = 'opacity 0.3s ease';
        qrPlaceholder.style.opacity = '0';
        enableTranslation(sessionId);
        setTimeout(() => {
          qrPlaceholder.innerHTML = '<p class="text-gray-500">QR code will appear here when you enable the translator</p>';
          qrPlaceholder.style.opacity = '1';
        }, 300);
      } else {
        addLogEntry(`Failed to reset connection: ${data.message}`, 'error', sessionId);
        showNotification(sessionId, `Failed to reset connection: ${data.message}`, 'error');
      }
    } catch (error) {
      addLogEntry(`Error resetting connection: ${error.message}`, 'error', sessionId);
      showNotification(sessionId, 'Error resetting connection', 'error');
    }
  }

  // Function to delete connection
  async function deleteConnection(sessionId) {
    try {
      const response = await fetch(`/api/connections/${sessionId}`, {
        method: 'DELETE',
        headers: {
          'Content-Type': 'application/json'
        }
      });
      
      const data = await response.json();
      
      if (data.success) {
        // Remove card from DOM with animation
        const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
        if (card) {
          card.style.transition = 'all 0.5s ease';
          card.style.transform = 'translateX(100px)';
          card.style.opacity = '0';
          
          setTimeout(() => {
            card.remove();
            
            // If no more connections, show empty state
            if (connectionList.children.length === 0) {
              connectionList.innerHTML = `
                <div class="bg-white rounded-lg shadow-lg p-6 text-center connection-list-empty-state">
                  <i class="fas fa-mobile-alt text-5xl text-gray-300 mb-4"></i>
                  <h3 class="text-xl font-medium text-gray-700 mb-2">No Connections</h3>
                  <p class="text-gray-500 mb-4">Click the "Add New Connection" button to create your first WhatsApp connection.</p>
                </div>
              `;
            }
          }, 500);
        }
        
        // Remove from connections cache
        delete connections[sessionId];
        
        addLogEntry(`Connection ${sessionId} deleted`, 'info');
      } else {
        addLogEntry(`Failed to delete connection: ${data.message}`, 'error');
      }
    } catch (error) {
      addLogEntry(`Error deleting connection: ${error.message}`, 'error');
    }
  }

  // Function to check connection status
  function checkConnectionStatus() {
    console.log('Checking connection status for all cards...');
    
    // For each connection card in the DOM
    document.querySelectorAll('.connection-card').forEach(card => {
      const sessionId = card.dataset.sessionId;
      
      // Get connection status from server
      fetch(`/api/connections/${sessionId}/status`)
        .then(response => response.json())
        .then(data => {
          if (data.success) {
            const qrPlaceholder = card.querySelector('.qr-placeholder');
            
            if (data.isConnected) {
              console.log(`Connection ${sessionId} is connected, updating UI`);
              // Set connected UI
              qrPlaceholder.innerHTML = `
                <div class="flex flex-col items-center justify-center p-4">
                  <i class="fas fa-check-circle text-whatsapp-dark text-5xl mb-3"></i>
                  <p class="text-whatsapp-dark font-semibold">מחובר לווצאפ!</p>
                </div>
              `;
              
              // Also update the status indicator
              updateStatusUI(sessionId, data.translationEnabled);
            } else {
              console.log(`Connection ${sessionId} is not connected, showing QR placeholder`);
              // Set QR placeholder UI
              if (qrPlaceholder.querySelector('.fa-check-circle') === null) {
                qrPlaceholder.innerHTML = '<p class="text-gray-500">קוד QR יוצג כאן בעת הצורך</p>';
              }
            }
          }
        })
        .catch(error => {
          console.error(`Error checking connection status for ${sessionId}:`, error);
        });
    });
  }
  
  // ---------------
  // INITIALIZATION
  // ---------------
  
  // Try to load user data first
  try {
    const userData = await fetchUserData();
    if (userData) {
      updateUserInfo(userData);
    } else {
      console.warn("Could not load user data during initialization");
    }
  } catch (e) {
    console.error("Error during user data initialization:", e);
  }
  
  // Add event handlers for add connection button
  if (addConnectionBtn) {
    // Just add the handler directly, relying on the function-level lock to prevent duplicates
    addConnectionBtn.addEventListener('click', addConnection);
    addRippleEffect(addConnectionBtn);
    console.log("Set up add connection button");
  }

  
  // Add event listener to logout button
 // Add event listener to logout button
if (logoutBtn) {
  // Add a flag to prevent multiple handlers
  if (!logoutBtn.hasAttribute('data-has-logout-handler')) {
    logoutBtn.addEventListener('click', function() {
      // Prevent multiple rapid executions
      if (window.isLoggingOut) {
        console.log("Ignoring duplicate logout click");
        return;
      }
      
      window.isLoggingOut = true;
      setTimeout(() => {
        window.isLoggingOut = false;
      }, 1000); // Lock for 1 second
      
      // Show confirmation dialog
      if (confirm('Are you sure you want to log out?')) {
        // Disable the button and show loading state
        logoutBtn.disabled = true;
        logoutBtn.innerHTML = '<i class="fas fa-spinner fa-spin mr-2"></i> Logging out...';
        
        // Force logout function (used whether API call succeeds or fails)
        function forceLogout(redirectUrl) {
          // Clear all cookies
          document.cookie.split(';').forEach(function(c) {
            const cookieName = c.trim().split('=')[0];
            document.cookie = `${cookieName}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/Login;`;
            document.cookie = `${cookieName}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/Login; domain=${window.location.hostname}`;
          });
          
          // Clear storage
          try {
            localStorage.clear();
            sessionStorage.clear();
          } catch (e) {
            console.error('Storage clear error:', e);
          }
          
          // Log success message
          addLogEntry('Logged out successfully. Redirecting...', 'success');
          
          // Redirect to login page with cache-busting
          setTimeout(function() {
            window.location.href = redirectUrl || '/login?t=' + Date.now();
          }, 500);
        }
        
        // Try API logout first
        fetch('/api/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json'
          }
        })
        .then(response => response.json())
        .then(data => {
          // If server provides a redirect URL, use it, otherwise use default
          const redirectUrl = '/login?t=' + Date.now();
          forceLogout(redirectUrl);
        })
        .catch(error => {
          console.error('Logout API error:', error);
          // Still force logout even if API call fails
          forceLogout();
        });
      } else {
        // Reset the logging out flag if canceled
        window.isLoggingOut = false;
      }
    });
    
    // Mark the button as having a handler attached
    logoutBtn.setAttribute('data-has-logout-handler', 'true');
  }
}
  
  // Fetch initial connections data
  fetch('/api/connections')
    .then(response => {
      if (response.status === 401) {
        // Redirect to access-denied if unauthorized
        window.location.href = '/access-denied';
        throw new Error('Unauthorized');
      }
      return response.json();
    })
    .then(data => {
      if (data.success) {
        // Update client count
        updateClientCount(data.activeClients);
        
        // Update user info
        if (data.user) {
          updateUserInfo(data.user);
        }
        
        // Clear connection list
        connectionList.innerHTML = '';
        
        // Create cards for each connection or show empty state
        if (data.connections.length === 0) {
          // Show empty state instead of auto-creating a connection
          connectionList.innerHTML = `
            <div class="bg-white rounded-lg shadow-lg p-6 text-center connection-list-empty-state">
              <i class="fas fa-mobile-alt text-5xl text-gray-300 mb-4"></i>
              <h3 class="text-xl font-medium text-gray-700 mb-2">No Connections</h3>
              <p class="text-gray-500 mb-4">Click the "Add New Connection" button to create your first WhatsApp connection.</p>
            </div>
          `;
        } else {
          data.connections.forEach(conn => {
            // Pass the user ID to createConnectionCard
            createConnectionCard(conn.id, conn.translationEnabled, conn.userId);
          });
        }
        
        addLogEntry('Dashboard connected', 'success');
        updateAddConnectionButtonState();
        // Check connection status for all cards
        checkConnectionStatus();
        
        // Call checkConnectionStatus every 10 seconds
        setInterval(checkConnectionStatus, 10000);
      }
    })
    .catch(error => {
      if (error.message !== 'Unauthorized') {
        addLogEntry(`Failed to get connections: ${error.message}`, 'error');
      }
    });
  
  // ---------------
  // SOCKET EVENT HANDLERS
  // ---------------
  
  // Socket connection events
  socket.on('connect', () => {
    console.log('Socket connected successfully');
    addLogEntry('Real-time connection established', 'success');
  });
  
  socket.on('connect_error', (error) => {
    console.error('Socket connection error:', error);
    addLogEntry('Connection to server lost. Please refresh the page.', 'error');
    
    // If it's an authentication error, redirect to access-denied
    if (error.message === 'Authentication error') {
      window.location.href = '/access-denied';
    }
  });
  
  // Status update events
  socket.on('status_update', (data) => {
    const { sessionId, active } = data;
    updateStatusUI(sessionId, active);
    addLogEntry(`Translator status changed to: ${active ? 'active' : 'disabled'}`, active ? 'success' : 'info', sessionId);
  });
  
  // Client count updates
  socket.on('client_count_update', (data) => {
    updateClientCount(data.count);
  });
  
  // Bot log messages
  socket.on('bot_log', (data) => {
    const { sessionId, message, type } = data;
    addLogEntry(message, type || 'info', sessionId);
  });
  
  // QR code events
  socket.on('qr_code', (data) => {
    const { sessionId, qrDataURL } = data;
    
    if (qrDataURL) {
      // Find the card 
      const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
      
      // If card exists, display the QR code
      if (card) {
        displayQRCode(sessionId, qrDataURL);
      }
    }
  });
  
  // Connection status updates
  socket.on('connection_update', (data) => {
    const { sessionId, status } = data;
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    
    if (card) {
      if (status === 'connected') {
        addLogEntry('WhatsApp connection established successfully', 'success', sessionId);
        
        // Update QR code area
        const qrPlaceholder = card.querySelector('.qr-placeholder');
        qrPlaceholder.style.transition = 'opacity 0.3s ease';
        qrPlaceholder.style.opacity = '0';
        
        setTimeout(() => {
          qrPlaceholder.innerHTML = `
            <div class="flex flex-col items-center justify-center p-4">
              <i class="fas fa-check-circle text-whatsapp-dark text-5xl mb-3"></i>
              <p class="text-whatsapp-dark font-semibold">מחובר לווצאפ!</p>
            </div>
          `;
          qrPlaceholder.style.opacity = '1';
        }, 300);
      } else if (status === 'disconnected') {
        // Handle disconnection
        addLogEntry('WhatsApp connection lost', 'error', sessionId);
      }
    }
  });
  
  // Connection created event
  // Connection created event
socket.on('connection_created', (data) => {
  const { sessionId, userId } = data;
  
  // Only create the card if:
  // 1. It doesn't already exist
  // 2. The userId in the event matches currentUser.id OR currentUser is admin
  if (!document.querySelector(`.connection-card[data-session-id="${sessionId}"]`) && 
      (userId === currentUser.id || (currentUser && currentUser.isAdmin))) {
    createConnectionCard(sessionId, false, userId);
    
    // Log for debugging
    console.log(`Created card for session ${sessionId} from socket event, userId: ${userId}`);
  } else {
    console.log(`Ignoring connection_created event for session ${sessionId}, userId: ${userId}`);
  }
});
  
  // Connection deleted event
  socket.on('connection_deleted', (data) => {
    const { sessionId } = data;
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    
    if (card) {
      card.style.transition = 'all 0.5s ease';
      card.style.transform = 'translateX(100px)';
      card.style.opacity = '0';
      
      setTimeout(() => {
        card.remove();
        
        // If no more connections, show empty state
        if (connectionList.children.length === 0) {
          connectionList.innerHTML = `
            <div class="bg-white rounded-lg shadow-lg p-6 text-center connection-list-empty-state">
              <i class="fas fa-mobile-alt text-5xl text-gray-300 mb-4"></i>
              <h3 class="text-xl font-medium text-gray-700 mb-2">No Connections</h3>
              <p class="text-gray-500 mb-4">Click the "Add New Connection" button to create your first WhatsApp connection.</p>
            </div>
          `;
        }
      }, 500);
      
      // Remove from connections cache
      delete connections[sessionId];
    }
  });
  
  // Reset complete event
  socket.on('reset_complete', ({ sessionId }) => {
    addLogEntry(`Reset complete for session: ${sessionId}`, 'success', sessionId);
  
    // Update QR placeholder
    const card = document.querySelector(`.connection-card[data-session-id="${sessionId}"]`);
    if (card) {
      const qrPlaceholder = card.querySelector('.qr-placeholder');
      if (qrPlaceholder) {
        qrPlaceholder.innerHTML = `
          <div class="flex flex-col items-center justify-center p-4">
            <i class="fas fa-sync-alt text-yellow-500 text-4xl mb-3 animate-spin"></i>
            <p class="text-yellow-600 font-medium">Reset complete. Click "Enable" to generate a new QR code.</p>
          </div>
        `;
      }
    }
  });
});