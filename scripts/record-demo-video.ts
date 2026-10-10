import { chromium } from 'playwright';
import path from 'node:path';
import fs from 'node:fs';
import { execSync } from 'node:child_process';

const BASE_URL = process.env.DEMO_URL || 'http://localhost:3005';
const VIDEO_DIR = path.resolve(process.cwd(), 'demo-video');
const FFMPEG_PATH = path.resolve(
  process.env.LOCALAPPDATA || 'C:\\Users\\hamma\\AppData\\Local',
  'ms-playwright\\ffmpeg-1013\\ffmpeg-win64.exe'
);

if (!fs.existsSync(VIDEO_DIR)) {
  fs.mkdirSync(VIDEO_DIR, { recursive: true });
}

function delay(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function main() {
  console.log(`🎬 Starting Healthcare Triage Demonstration Video Recording...`);
  console.log(`Target: ${BASE_URL}`);
  console.log(`Output Directory: ${VIDEO_DIR}`);

  const browser = await chromium.launch({
    headless: true,
  });

  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    recordVideo: {
      dir: VIDEO_DIR,
      size: { width: 1280, height: 720 },
    },
    colorScheme: 'light',
  });

  const page = await context.newPage();

  try {
    // -------------------------------------------------------------------------
    // SCENE 1: Sign-in & Authentication (Health Worker Asha Patnaik)
    // -------------------------------------------------------------------------
    console.log('--- Scene 1: Login & Authentication ---');
    await page.goto(`${BASE_URL}/login`, { waitUntil: 'networkidle' });
    await delay(2500);

    // Click demo sign-in for Health Worker (Asha Patnaik)
    const hwButton = page.locator('button:has-text("Health Worker"), button:has-text("Asha Patnaik")').first();
    if (await hwButton.isVisible()) {
      await hwButton.click();
    } else {
      await page.click('button[type="submit"]');
    }

    await page.waitForURL('**/dashboard', { timeout: 15000 });
    await delay(3000);

    // -------------------------------------------------------------------------
    // SCENE 2: Health Worker Dashboard & Guided Case Intake
    // -------------------------------------------------------------------------
    console.log('--- Scene 2: Health Worker Dashboard & Intake ---');
    // Smooth scroll down dashboard to showcase stat cards and quick actions
    await page.evaluate(() => window.scrollBy({ top: 320, behavior: 'smooth' }));
    await delay(2000);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await delay(1500);

    // Navigate to New Case form
    await page.goto(`${BASE_URL}/cases/new`, { waitUntil: 'networkidle' });
    await delay(2500);

    // Fill in Patient Demographics
    const nameInput = page.locator('input[id*="fullName"], input[name*="fullName"]').first();
    if (await nameInput.isVisible()) {
      await nameInput.fill('Sunil Mishra');
      await delay(700);
    }

    const ageInput = page.locator('input[id*="age"], input[name*="age"]').first();
    if (await ageInput.isVisible()) {
      await ageInput.fill('48');
      await delay(700);
    }

    const complaintInput = page.locator('input[id*="chiefComplaint"], input[name*="chiefComplaint"]').first();
    if (await complaintInput.isVisible()) {
      await complaintInput.fill('Severe crushing chest pain radiating to left arm');
      await delay(1000);
    }

    const narrativeTextarea = page.locator('textarea').first();
    if (await narrativeTextarea.isVisible()) {
      await narrativeTextarea.fill(
        'Patient reports acute retrosternal chest pain starting 1 hour ago while walking. Diaphoresis, severe shortness of breath. SpO2 88%, pulse 112 bpm. History of hypertension.',
      );
      await delay(1500);
    }

    // Check consent checkbox
    const consentCheckbox = page.locator('input[type="checkbox"]').first();
    if (await consentCheckbox.isVisible()) {
      await consentCheckbox.check();
      await delay(1200);
    }

    // Submit case
    const submitBtn = page.locator('button:has-text("Create"), button:has-text("Submit"), button:has-text("Start triage")').first();
    if (await submitBtn.isVisible()) {
      await submitBtn.click();
      await delay(3000);
    }

    // -------------------------------------------------------------------------
    // SCENE 3: Triage Queue & All 4 Triage Colors
    // -------------------------------------------------------------------------
    console.log('--- Scene 3: Triage Queue with 4 Colors ---');
    await page.goto(`${BASE_URL}/cases`, { waitUntil: 'networkidle' });
    await delay(3000);

    // Scroll through the queue showing Red, Yellow, Green, and Blue cases
    await page.evaluate(() => window.scrollBy({ top: 380, behavior: 'smooth' }));
    await delay(3000);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await delay(1500);

    // -------------------------------------------------------------------------
    // SCENE 4: Case Workspace & Gemini Triage Acuity Popover
    // -------------------------------------------------------------------------
    console.log('--- Scene 4: Case Workspace & Gemini Acuity Badge ---');
    // Find and open CAS-0001 (Red Urgent Case) or first row
    const redCaseLink = page.locator('a:has-text("CAS-0001")').first();
    if (await redCaseLink.isVisible()) {
      const caseHref = await redCaseLink.getAttribute('href');
      if (caseHref) {
        await page.goto(`${BASE_URL}${caseHref}`, { waitUntil: 'networkidle' });
      } else {
        await redCaseLink.click();
      }
      await delay(3000);
    }

    // Click the Gemini Triage Acuity Hero Badge
    const geminiBadge = page.locator('button[title*="Gemini"], button:has-text("Immediate"), button:has-text("Urgent")').first();
    if (await geminiBadge.isVisible()) {
      console.log('Opening Gemini Acuity Popover...');
      await geminiBadge.click();
      await delay(3500); // Allow viewer to inspect Gemini Triage Analysis
      const dismissBtn = page.locator('button:has-text("Dismiss")').first();
      if (await dismissBtn.isVisible()) {
        await dismissBtn.click();
      } else {
        await geminiBadge.click();
      }
      await delay(1500);
    }

    // Smooth scroll through Clinical Workspace (Warning signals, Symptoms, Narrative)
    await page.evaluate(() => window.scrollBy({ top: 400, behavior: 'smooth' }));
    await delay(2500);
    await page.evaluate(() => window.scrollBy({ top: 350, behavior: 'smooth' }));
    await delay(2500);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
    await delay(1500);

    // -------------------------------------------------------------------------
    // SCENE 5: Switch to Doctor & "Change Triage Category" Modal
    // -------------------------------------------------------------------------
    console.log('--- Scene 5: Doctor Review & Triage Category Modal ---');
    // Switch to Doctor via demo role switch API and UI
    await page.evaluate(() => {
      return fetch('/api/demo/switch-role', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: 'DOCTOR' }),
      });
    });
    await delay(1000);

    // Navigate to Doctor dashboard to show doctor view
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
    await delay(2500);

    // Navigate to Cases queue
    await page.goto(`${BASE_URL}/cases`, { waitUntil: 'networkidle' });
    await delay(2000);

    // Open CAS-0001 as Doctor
    const doctorCaseLink = page.locator('a:has-text("CAS-0001")').first();
    if (await doctorCaseLink.isVisible()) {
      const caseHref = await doctorCaseLink.getAttribute('href');
      if (caseHref) {
        await page.goto(`${BASE_URL}${caseHref}`, { waitUntil: 'networkidle' });
      } else {
        await doctorCaseLink.click();
      }
      await delay(3000);
    }

    // Open "Change triage category" modal
    const changeCategoryBtn = page.locator('button:has-text("Change triage category")').first();
    if (await changeCategoryBtn.isVisible()) {
      console.log('Opening Change triage category modal...');
      await changeCategoryBtn.click();
      await delay(3000);

      // Select Yellow (REVIEW) in the dropdown
      const selectCategory = page.locator('select#category-select').first();
      if (await selectCategory.isVisible()) {
        await selectCategory.selectOption('REVIEW');
        await delay(1500);
      }

      // Select Priority 2
      const selectPriority = page.locator('select#priority-select').first();
      if (await selectPriority.isVisible()) {
        await selectPriority.selectOption('2');
        await delay(1000);
      }

      // Enter clinical rationale
      const reasonTextarea = page.locator('textarea#category-reason').first();
      if (await reasonTextarea.isVisible()) {
        await reasonTextarea.fill(
          'Patient vitals stabilized following immediate clinical evaluation and sublingual nitrate administration. Transitioning priority to Urgent Clinical Review queue.'
        );
        await delay(2000);
      }

      // Save category change
      const saveBtn = page.locator('button:has-text("Record category change")').first();
      if (await saveBtn.isVisible()) {
        await saveBtn.click();
        await delay(3500);
      }
    }

    // -------------------------------------------------------------------------
    // SCENE 6: Triage Explanation & Audit History Trail
    // -------------------------------------------------------------------------
    console.log('--- Scene 6: Triage Explanation & Audit History ---');
    // Click Triage explanation tab
    const explanationTab = page.locator('button:has-text("explanation"), button:has-text("Explanation")').first();
    if (await explanationTab.isVisible()) {
      await explanationTab.click();
      await delay(3000);
      await page.evaluate(() => window.scrollBy({ top: 350, behavior: 'smooth' }));
      await delay(2500);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await delay(1500);
    }

    // Click Audit history tab
    const auditTab = page.locator('button:has-text("Audit"), button:has-text("history")').first();
    if (await auditTab.isVisible()) {
      await auditTab.click();
      await delay(3000);
      await page.evaluate(() => window.scrollBy({ top: 350, behavior: 'smooth' }));
      await delay(2500);
      await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'smooth' }));
      await delay(1500);
    }

    // -------------------------------------------------------------------------
    // SCENE 7: Referral Network & Concluding Overview
    // -------------------------------------------------------------------------
    console.log('--- Scene 7: Referrals & Closing ---');
    await page.goto(`${BASE_URL}/referrals`, { waitUntil: 'networkidle' });
    await delay(3000);

    // Return to dashboard
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'networkidle' });
    await delay(3000);

    console.log('🎬 Video recording completed successfully!');
  } catch (err) {
    console.error('Error during recording:', err);
  } finally {
    // Close context to flush video to disk
    const videoObj = page.video();
    await context.close();
    await browser.close();

    if (videoObj) {
      const savedPath = await videoObj.path();
      console.log(`\n🎉 Recorded Video File Saved: ${savedPath}`);
      const finalWebm = path.join(VIDEO_DIR, 'healthcare-triage-demo.webm');
      try {
        fs.copyFileSync(savedPath, finalWebm);
        console.log(`✓ Copied to standard location: ${finalWebm}`);
      } catch (e) {
        console.warn('Copy error:', e);
      }

      // Convert to MP4 using Playwright ffmpeg if available
      if (fs.existsSync(FFMPEG_PATH)) {
        const finalMp4 = path.join(VIDEO_DIR, 'healthcare-triage-demo.mp4');
        console.log(`\n🔄 Transcoding to MP4 using FFmpeg...`);
        try {
          execSync(`"${FFMPEG_PATH}" -y -i "${finalWebm}" -c:v libx264 -pix_fmt yuv420p -crf 23 -preset fast "${finalMp4}"`, {
            stdio: 'inherit',
          });
          console.log(`🎉 Transcoded MP4 Ready: ${finalMp4}`);
        } catch (transcodeErr) {
          console.warn('Transcode notice:', transcodeErr);
        }
      }
    }
  }
}

main().catch(console.error);
