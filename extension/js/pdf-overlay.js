// Floating "WaspLine" button for PDFs opened in the browser's own PDF viewer.
//
// The built-in viewer is a protected browser surface, so an extension cannot
// style the PDF content itself. This script is injected into the outer PDF
// tab (which is a normal document) and puts a single button over the viewer.
// Clicking it asks the background worker to reopen the same PDF in the
// bundled reader, where the WaspLine gradient is rendered.
(() => {
	const BUTTON_ID = "dp-wasp-pdf-button";

	function mount() {
		if (document.getElementById(BUTTON_ID)) return;

		const button = document.createElement("button");
		button.id = BUTTON_ID;
		button.type = "button";
		button.title = "Open this PDF with WaspLine gradients";
		button.setAttribute("aria-label", "Open this PDF in the WaspLine reader");
		button.style.cssText = [
			"all: initial",
			"position: fixed",
			"right: 18px",
			"bottom: 18px",
			"z-index: 2147483647",
			"display: inline-flex",
			"align-items: center",
			"gap: 7px",
			"padding: 10px 15px",
			"border: 0",
			"border-radius: 999px",
			"background: linear-gradient(100deg, #1a73e8 0%, #8e44e8 48%, #d93025 100%)",
			"color: #fff",
			"font: 600 13px/1 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
			"letter-spacing: .1px",
			"box-shadow: 0 4px 18px rgba(0, 0, 0, .45)",
			"cursor: pointer",
			"user-select: none",
			"transition: transform .12s ease, filter .12s ease",
			"font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
		].join(";");

		const mark = document.createElement("span");
		mark.textContent = "≋";
		mark.setAttribute("aria-hidden", "true");
		mark.style.cssText = "font-size: 17px; line-height: 1; margin-top: -1px;";
		const label = document.createElement("span");
		label.textContent = "WaspLine";

		button.appendChild(mark);
		button.appendChild(label);

		if (typeof button.addEventListener === "function") {
			button.addEventListener("mouseenter", () => {
				button.style.filter = "brightness(1.08)";
				button.style.transform = "translateY(-1px)";
			});
			button.addEventListener("mouseleave", () => {
				button.style.filter = "";
				button.style.transform = "";
			});
		}

		button.addEventListener("click", (event) => {
			event.preventDefault();
			event.stopPropagation();
			button.disabled = true;
			label.textContent = "Opening…";
			try {
				chrome.runtime.sendMessage(
					{ reqtype: "open-pdf-reader", url: location.href },
					() => {
						if (chrome.runtime.lastError) {
							button.disabled = false;
							label.textContent = "WaspLine";
							button.title = "Could not open the reader — try the toolbar button";
						}
					}
				);
			} catch (_) {
				button.disabled = false;
				label.textContent = "WaspLine";
			}
		});

		document.documentElement.appendChild(button);
	}

	if (document.readyState === "loading") {
		document.addEventListener("DOMContentLoaded", mount, { once: true });
	} else {
		mount();
	}
})();
