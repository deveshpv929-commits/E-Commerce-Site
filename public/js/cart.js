document.addEventListener('DOMContentLoaded', () => {
  // Add to cart AJAX
  const addToCartBtns = document.querySelectorAll('.add-to-cart-btn');
  addToCartBtns.forEach(btn => {
    btn.addEventListener('click', async (e) => {
      e.preventDefault();
      const productId = btn.getAttribute('data-id');
      const qtyInput = document.getElementById('qty-input');
      const quantity = qtyInput ? parseInt(qtyInput.value) : 1;
      
      const originalText = btn.textContent;
      btn.disabled = true;
      btn.textContent = 'Adding...';
      
      try {
        const response = await fetch('/cart/add', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ productId: parseInt(productId), quantity })
        });
        
        const data = await response.json();
        
        if (response.ok) {
          const badge = document.getElementById('cart-badge-count');
          if (badge) {
            badge.textContent = data.cartCount;
            // Simple scale animation
            badge.style.transform = 'scale(1.3)';
            badge.style.backgroundColor = 'var(--brand-primary)';
            setTimeout(() => {
              badge.style.transform = 'scale(1)';
              badge.style.backgroundColor = 'var(--brand-secondary)';
            }, 300);
          }
          btn.textContent = 'Added!';
          btn.style.backgroundColor = 'var(--accent-success)';
          setTimeout(() => {
            btn.textContent = originalText;
            btn.style.backgroundColor = '';
            btn.disabled = false;
          }, 1500);
        } else {
          alert(data.error || 'Failed to add item to cart.');
          btn.textContent = originalText;
          btn.disabled = false;
        }
      } catch (err) {
        console.error('Error adding to cart:', err);
        alert('Error connecting to server.');
        btn.textContent = originalText;
        btn.disabled = false;
      }
    });
  });

  // Update quantity on cart page
  const updateQtyBtns = document.querySelectorAll('.update-qty-btn');
  updateQtyBtns.forEach(btn => {
    btn.addEventListener('click', async (e) => {
      const productId = btn.getAttribute('data-id');
      const action = btn.getAttribute('data-action');
      const input = document.querySelector(`.item-qty-input[data-id="${productId}"]`);
      if (!input) return;
      
      let currentQty = parseInt(input.value);
      let newQty = action === 'inc' ? currentQty + 1 : currentQty - 1;
      
      if (newQty < 1) return; // Can't be less than 1 (use remove button instead)
      
      try {
        const response = await fetch('/cart/update', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({ productId: parseInt(productId), quantity: newQty })
        });
        
        const data = await response.json();
        if (response.ok) {
          // Simply reload the page to refresh all totals and check stock limits
          window.location.reload();
        } else {
          alert(data.error || 'Failed to update quantity.');
        }
      } catch (err) {
        console.error('Error updating quantity:', err);
        alert('Error connecting to server.');
      }
    });
  });
});
