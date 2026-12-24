/* Interface translations only. Product names and stock records keep their stored values. */
(() => {
  "use strict";
  const savedLang = localStorage.getItem("sweeo-language");
  const lang = ["th", "en", "zh-TW"].includes(savedLang) ? savedLang : "th";
  window.SWEEO_I18N = { lang };
  document.documentElement.lang = lang;
  if (lang === "en") document.title = "SWEEO Stock";
  if (lang === "zh-TW") document.title = "SWEEO 庫存管理";

  const english = {
    "เต็มจอ": "Full screen", "ย่อ": "Exit full screen", "ลากเพื่อหมุน": "Drag to rotate", "ลากเพื่อเลื่อน": "Drag to move", "ซูมเข้า": "Zoom in", "ซูมออก": "Zoom out", "ขึ้นสูง": "Go up", "ลงต่ำ": "Go down", "สูง": "Height", "ไปข้างหน้า": "Forward", "ถอยหลัง": "Back", "ไปทางซ้าย": "Left", "ไปทางขวา": "Right", "แตะพาเลทเพื่อดูสินค้า กดปุ่มลูกศรค้างเพื่อเคลื่อนที่ ลากเพื่อหมุน": "Tap a pallet to see its items. Hold an arrow to move, drag to rotate.",
    "กรุณาใส่ชื่อ": "Enter a name", "กว้าง (ช่อง)": "Width (cells)", "กำลังโหลดผัง…": "Loading layout…", "กำลังโหลดภาพ 3D…": "Loading 3D view…", "ขนาดไม่ถูกต้อง หรือเลยขอบคลัง": "Invalid size, or outside the warehouse", "ของหมดแล้ว": "out of stock", "คงเหลือทั้งหมด": "Total balance", "ค้นหาตำแหน่งสินค้าในคลัง": "Find an item in the warehouse", "ค้นหาว่าสินค้าอยู่ตรงไหน": "Find where an item is", "จำนวนต้องเป็นจำนวนเต็ม": "Quantity must be a whole number", "จำนวนบนพาเลทนี้": "Quantity on this pallet", "จำนวนบนแต่ละพาเลทคิดจากยอดคงเหลือปัจจุบัน แบ่งตามสัดส่วนที่บันทึกไว้ในผัง เครื่องหมาย ≈ คือค่าประมาณ ขนาดอาคารและความสูงของกองเป็นภาพประกอบ ไม่ใช่ขนาดที่วัดจริง": "Pallet quantities split the current balance by the proportions saved in the layout. ≈ means estimated. Building size and stack height are illustrative, not measured.", "จุด": "spots", "ชิ้น ใน": "pcs in", "ช่องว่าง": "Empty cell", "ดูในผัง 3D": "Show in 3D plan", "ตำแหน่งนี้มีของวางอยู่แล้ว": "Something is already placed here", "ตำแหน่งในผังคลัง": "Warehouse position", "บันทึกผังแล้ว": "Layout saved", "ผังคลัง 3D": "3D warehouse", "พาเลท": "pallets", "พาเลทสินค้า": "Product pallet", "พิมพ์รุ่นหรือรหัสสินค้า": "Type a model or item code", "ภาพ 3D ของคลังสินค้า ใช้ช่องค้นหาด้านบนเพื่อหาตำแหน่งสินค้า": "3D view of the warehouse. Use the search box above to find an item.", "ภาพ 3D หยุดชั่วคราว ถ้าไม่กลับมา ให้กดปุ่มรีเฟรช ↻": "The 3D view paused. If it does not return, tap refresh ↻", "มองจากบน": "Top", "มากกว่ายอดคงเหลือทั้งหมด": "More than the total balance", "มีคนแก้ผังตรงนี้ก่อนแล้ว กรุณาดูผังล่าสุดแล้วลองใหม่": "Someone changed this spot first. Check the latest layout and try again.", "ยกเลิกการย้าย": "Cancel move", "ยังไม่มีสินค้า ค้นหาด้านล่างเพื่อเพิ่ม": "No items yet. Search below to add one.", "ยังไม่มีในผัง": "not on the plan yet", "ยังไม่ได้ระบุสินค้าบนพาเลทนี้": "No item set for this pallet", "ย้อนกลับแล้ว": "Undone", "ย้ายที่": "Move", "ย้ายแล้ว": "Moved", "ลึก (ช่อง)": "Depth (cells)", "วางในผังแล้ว": "Placed on the plan", "สลับที่แล้ว": "Swapped", "สินค้าที่ปิดใช้งานแล้ว": "Inactive item", "สินค้าที่มีของแต่ยังไม่มีในผัง": "In stock but not on the plan", "สินค้าบนพาเลทนี้": "Items on this pallet", "หมด": "empty", "หมดคลังแล้ว": "Out of stock", "ห้อง / พื้นที่": "Room / area", "อยู่ที่นี่ที่เดียว": "Only stored here", "เครื่องนี้แสดงภาพ 3D ไม่ได้ ยังค้นหาตำแหน่งสินค้าด้านล่างได้": "This device cannot show 3D. You can still search for item positions.", "เช่น ออฟฟิศ โต๊ะทำงาน ประตู": "e.g. office, work desk, door", "เป็นอะไร": "Type", "เพิ่มของตรงนี้": "Add here", "เพิ่มของที่ช่อง": "Add at cell", "เพิ่มสินค้า": "Add item", "เลยขอบคลัง": "Outside the warehouse", "เลือกสินค้า หรือใส่ชื่อของที่วาง": "Choose an item, or name what is placed here", "เสร็จแล้ว": "Done", "เอาออก": "Remove", "เอาออกจากผัง": "Remove from plan", "เอาออกจากผังแล้ว": "Removed from plan", "แก้ของบนพาเลท": "Edit pallet items", "แก้ชื่อ / ขนาด": "Edit name / size", "แก้ล่าสุด": "Last edited", "แก้ไขช่อง": "Edit cell", "แก้ไขผัง": "Edit layout", "แตะช่องที่จะย้ายไป ถ้ามีของวางอยู่จะสลับที่กัน": "Tap the destination. If it is occupied, the two swap.", "แตะช่องที่จะวางสินค้านี้": "Tap the cell for this item", "แตะพาเลทเพื่อดูสินค้า นิ้วเดียวหมุน สองนิ้วเลื่อนและซูม": "Tap a pallet to see its items. One finger rotates, two fingers pan and zoom.", "แตะพาเลทเพื่อย้ายหรือแก้ไข แตะช่องว่างเพื่อเพิ่มของ": "Tap a pallet to move or edit it. Tap an empty cell to add.", "แบ่งไว้": "allocated", "โซนเก็บของ": "Storage zone", "โซนเก็บของ (รหัสที่เก็บ)": "Storage zone (location code)", "ในคลัง": "Inside", "ใส่รหัสให้ตรงกับช่อง “ที่เก็บ” ของสินค้า เช่น AA แล้วแอปจะดึงสินค้ามาแสดงเอง": "Use the same code as the item's storage field, e.g. AA, and the app lists its items.", "ไม่พบสินค้าที่ค้นหา": "No matching item", "ไม่มีสิทธิ์แก้ผังคลัง": "You do not have permission to edit the layout", "ไม่มีสินค้าที่ตั้ง “ที่เก็บ” เป็นรหัสนี้": "No items use this storage code", "ไม่ใส่ก็ได้ ใช้เมื่อไม่มีสินค้าในระบบ เช่น กล่องเปล่า": "Optional. For things not in the system, e.g. empty boxes.", "โหลดผังไม่สำเร็จ": "Could not load the layout",
    "โหลดสิทธิ์ผู้ใช้ไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วกดปุ่มรีเฟรช ↻": "Could not load your access. Check the internet connection, then press refresh ↻", "ออกจากระบบไม่สำเร็จ ตรวจอินเทอร์เน็ตแล้วลองใหม่": "Could not sign out. Check the internet connection and try again.", "ไม่พบใบส่งของตามลิงก์นี้": "The delivery note in this link was not found", "คำขอนี้ดำเนินการไปแล้ว": "This request has already been handled", "แสดง 500 รายการแรก เลือกเดือนหรือพิมพ์คำค้นหาเพื่อกรองให้แคบลง": "Showing the first 500 entries. Choose a month or search to narrow the list.", "รายการนี้อยู่ใน INV": "This line is on INV", "ถอดออกจาก INV ในแท็บ INV ก่อน แล้วจึงแก้หรือลบได้": "remove it from the INV in the INV tab first, then edit or delete it", "กรุณาระบุเลขที่และวันที่ INV": "Enter the INV number and date", "ใส่จำนวนที่นับได้เป็นจำนวนเต็ม (0 ขึ้นไป)": "Enter the counted quantity as a whole number (0 or more)", "การเชื่อมต่อหลุดระหว่างบันทึก ตรวจในแท็บประวัติก่อนว่ามีรายการนี้แล้วหรือยัง จึงค่อยกดยืนยันซ้ำ": "The connection dropped while saving. Check the History tab for this entry before confirming again.", "การเชื่อมต่อหลุดระหว่างบันทึก ตรวจในแท็บใบส่งของก่อนว่ามีรายการนี้แล้วหรือยัง จึงค่อยกดยืนยันซ้ำ": "The connection dropped while saving. Check the Delivery notes tab for this entry before confirming again.",
    "สินค้าที่จะนับ": "Items to count", "ค้นหารุ่น รหัส ที่เก็บ หรือเลขใบนับ": "Search model, code, location or tag no.", "ใบนับ": "tag", "ตรงกับแอป": "matches app", "ERP ไม่ตรงแอป": "ERP differs from app", "ควรนับให้ละเอียด": "count these carefully", "ERP ≠ แอป": "ERP ≠ app",
    "สั่งแล้ว รอของ": "Ordered, awaiting stock", "สั่งผลิตแล้ว รอของ": "Ordered from factory, awaiting stock", "บันทึกการสั่งผลิต": "Record production order", "สินค้าที่สั่งโรงงานแล้ว ระบบจะย้ายออกจาก \"ต้องสั่งผลิต\" ไปเป็น \"สั่งแล้ว รอของ\" จนกว่าจะบันทึกรับเข้า (STOCK IN) ครบ": "Items already ordered from the factory move from \"Reorder now\" to \"Ordered, awaiting stock\" until the full quantity is received (STOCK IN)", "เลข LOT": "LOT no.", "วันที่สั่ง": "Order date", "เช่น ส่ง Plan Order ทางอีเมล": "e.g. Plan Order sent by email", "+ เพิ่มสินค้า": "+ Add item", "ปิดรายการ": "Close line", "รอของ": "Awaiting stock", "รับแล้วบางส่วน": "Partly received", "เกิน 6 เดือน ยังไม่ได้รับ": "Over 6 months, not received", "รับครบแล้ว": "Fully received", "ปิดแล้ว": "Closed", "ยังไม่มีในระบบ": "not in the app yet", "ไม่มีรายการที่สั่งผลิตแล้วและรอของ": "No production orders awaiting stock", "กรุณาระบุเหตุผลที่ปิดรายการ": "Please give a reason for closing", "ปิดรายการแล้ว": "Line closed", "รุ่นหรือรหัสสินค้า (ยังไม่มีในระบบ พิมพ์ชื่อได้)": "Model or product code (type a name if not in the app)", "จำนวนที่สั่ง": "Order quantity", "ลบรายการ": "Remove line", "กรุณาเลือกสินค้าหรือพิมพ์ชื่อสินค้า": "Please choose an item or type its name", "จำนวนที่สั่งต้องเป็นจำนวนเต็มมากกว่า 0": "Order quantity must be a whole number above 0", "กรุณาใส่สินค้าอย่างน้อย 1 รายการ": "Please add at least 1 item", "บันทึกการสั่งผลิตแล้ว": "Production order recorded",
    "ตรงกับระบบ": "Matches the system", "ตรง": "Match",
    "ผู้ตรวจนับ": "Stock counter",
    "นับสต๊อก": "Stock count", "ดาวน์โหลด CSV": "Download CSV", "ระหว่างรอบนับ ระบบจะงดรับเข้า เบิกจ่าย รับคืน และลบรายการทั้งหมด (รวมใน LINE) จนกว่าจะยืนยันหรือยกเลิกรอบนับ": "While a count is open, all stock-in, dispatch, returns and deletions are blocked (including in LINE) until the count is confirmed or cancelled", "ชื่อรอบนับ": "Count name", "เช่น ตรวจนับประจำปี 2569": "e.g. Annual count 2026", "วันที่นับ": "Count date", "เปิดรอบนับ": "Start count", "ยังไม่มีรอบนับที่เปิดอยู่ ให้แอดมิน เจ้าของ หรือผู้ก่อตั้งเปิดรอบนับก่อน": "No count is open. Ask an Admin, Owner or Founder to start one", "ค้นหารุ่น รหัส หรือที่เก็บ": "Search model, code or location", "ค้นหาสินค้าที่จะนับ": "Search items to count", "กรองรายการนับ": "Filter count items", "เลือกแผนกที่นับ": "Choose departments to count", "ยังไม่นับ": "Not counted", "นับแล้ว": "Counted", "ไม่ตรงระบบ": "Differs from system", "ยืนยันปรับยอดตามผลนับ": "Confirm and adjust to counts", "ยกเลิกรอบนับ": "Cancel count", "รอบนับที่ผ่านมา": "Past counts", "ในระบบ": "System", "นับได้": "Counted", "จำนวนที่นับได้": "Counted quantity", "ส่วนต่าง": "Difference", "ใส่จำนวนเต็ม 0 ขึ้นไป": "Enter a whole number, 0 or more", "กำลังบันทึก…": "Saving…", "เปิดรอบนับตอนนี้? ระหว่างนับจะรับเข้า เบิกจ่าย และรับคืนไม่ได้ (รวมใน LINE) จนกว่าจะยืนยันหรือยกเลิกรอบนับ": "Start the count now? Stock-in, dispatch and returns will be blocked (including in LINE) until the count is confirmed or cancelled.", "เปิดรอบนับแล้ว": "Count started", "ยังไม่มีผลนับ": "No counts entered yet", "ยกเลิกรอบนับ? ผลนับที่กรอกไว้จะไม่ถูกนำไปปรับยอด และระบบจะกลับมารับเข้า/เบิกได้ตามปกติ": "Cancel this count? The entered counts will not adjust stock, and stock-in/dispatch will work normally again.", "ยกเลิกรอบนับแล้ว": "Count cancelled", "กำลังรีเฟรช": "Refreshing", "กดค้างไว้ 1.5 วินาทีเพื่อยืนยัน": "Press and hold 1.5 s to confirm", "ไม่ยกเลิก": "Keep", "ปิดการใช้งาน": "Deactivate", "ไม่ปิด": "Keep active", "ถอดออกจาก INV": "Remove from INV", "ไม่ถอด": "Keep", "เปลี่ยนสินค้า": "Change item", "ไม่เปลี่ยน": "Keep", "กำลังเปิดเวอร์ชันใหม่": "Opening the new version", "ออฟไลน์ รีเฟรชไม่ได้": "Offline, cannot refresh", "รีเฟรชข้อมูลแล้ว": "Data refreshed", "รีเฟรชไม่สำเร็จ ลองใหม่": "Refresh failed, try again", "รอบนับถูกยกเลิกแล้ว": "The count was cancelled", "รอบนับถูกปิดแล้ว": "The count has been closed", "นับครบแล้วแจ้งเจ้าของหรือผู้ก่อตั้งให้กดยืนยันปรับยอด": "When counting is finished, ask the Owner or Founder to confirm the adjustment", "แสดง 300 รายการแรก พิมพ์คำค้นหาเพื่อกรองให้แคบลง": "Showing the first 300 items. Type to narrow the list",
    "ราคา": "Prices", "มูลค่าสต็อก": "Stock value", "มูลค่าสต็อก (ราคาทุน)": "Stock value (at cost)", "ค้นหารุ่น รหัส หรือแผนก": "Search model, code or department", "ค้นหามูลค่าสต็อก": "Search stock value", "เรียงตาม": "Sort by", "มูลค่ามากไปน้อย": "Highest value first", "ของค้างก่อน": "Slow stock first", "อยู่ได้นานที่สุด": "Longest cover first", "ยังไม่มีข้อมูลต้นทุน": "No cost data yet", "มูลค่ารวม (บาท)": "Total value (THB)", "ของมูลค่ารวม": "of total value", "ยังไม่มีต้นทุน": "No cost yet", "รุ่นที่มียอดคงเหลือ": "models with stock", "ทุน/ชิ้น": "Cost/unit", "มูลค่า": "Value", "ไม่มียอดขาย": "No sales", "ของค้าง (พอขายเกิน 24 เดือน หรือไม่มียอดขายเฉลี่ย)": "Slow stock (over 24 months of cover or no average sales)", "ต้นทุนต่อชิ้น": "Unit cost", "มูลค่าคงเหลือ": "Stock value", "หมายเหตุต้นทุน": "Cost note", "ทั้งหมด": "All", "รายการราคา": "Price list", "ข้อมูลลับ · เห็นเฉพาะผู้ก่อตั้งและเจ้าของ": "Confidential · Founder and Owner only", "ราคาร้านค้า (Dealer): Pricelist 20.08.2025 (ราคาปรับแล้ว) · Project: Price list 01.01.2023": "Dealer price: Pricelist 20.08.2025 (adjusted price) · Project: Price list 01.01.2023", "ราคาร้านค้า (Dealer)": "Dealer price", "ราคาผู้ค้ารายย่อย: SWEEO Price List Update 8 June 2026": "Retail dealer price: SWEEO Price List Update 8 June 2026", "ชุดราคา": "Price set", "ผู้ค้ารายย่อย (ตามจำนวนลัง)": "Retail dealer (by cartons)", "ราคาตั้ง": "List price", "ตรวจรุ่นอีกครั้ง": "Check the model", "ย้อนกลับ": "Undo", "ไม่ย้อน": "Keep it", "ตัดสต๊อกแล้ว": "Stock deducted", "บันทึกรับเข้าแล้ว": "Receipt recorded:", "ย้อนการรับเข้า": "Undo the receipt of", "ยอดคงเหลือจะลดกลับ": "The balance goes back down.", "ย้อนการอนุมัติ": "Undo the approval of", "คืนยอดสต๊อกและคำขอกลับไปรออนุมัติ": "Stock is returned and the request goes back to pending.", "ย้อนการตัดสต๊อก": "Undo the stock deduction for", "คืนยอดสต๊อกและยกเลิกใบส่งของนี้": "Stock is returned and this delivery note is cancelled.", "ย้อนการรับเข้าแล้ว": "Receipt undone", "ย้อนแล้ว คำขอกลับไปรออนุมัติ": "Undone. The request is pending again", "ย้อนแล้ว ยกเลิกใบส่งของและคืนยอดสต๊อก": "Undone. Delivery note cancelled and stock returned", "ผู้ขอได้รับแจ้งผลอนุมัติใน LINE ไปแล้ว กรุณาแจ้งผู้ขอว่ายกเลิกการอนุมัติ": "The requester was already told on LINE it was approved. Please let them know it was undone.", "สั่งเหมือนครั้งก่อน": "Repeat a previous order", "เลือกลูกค้า แล้วเลือกใบส่งของที่จะใช้รายการซ้ำ": "Pick a customer, then the delivery note to copy", "ใช้รายการนี้": "Use these items", "รายการสินค้า": "items", "พิมพ์ชื่อลูกค้าเพื่อดูใบส่งของล่าสุด": "Type a customer name to see recent delivery notes", "ไม่พบใบส่งของของลูกค้านี้": "No delivery notes for this customer", "เติมรายการจาก": "Filled items from", "ข้ามสินค้าที่ปิดใช้งาน": "skipped inactive products", "รุ่นคล้ายกัน": "similar models", "1–2 ลัง": "1–2 cartons", "3 ลังขึ้นไป": "3+ cartons", "ค้นหาชื่อสินค้าหรือวัตต์": "Search product name or watt", "ค้นหาราคา": "Search prices", "หมวดสินค้า": "Product category", "ไม่พบรายการ": "No items found", "ชื่อสินค้า": "Product name", "วัตต์": "Watt", "บรรจุ/ลัง": "Pack/carton", "ไม่รวม VAT": "Ex. VAT", "รวม VAT": "Incl. VAT", "โหลดราคาไม่สำเร็จ ลองใหม่": "Could not load prices. Retry",
    "สต็อกสินค้า SWEEO": "SWEEO Stock",
    "กำลังโหลดข้อมูล": "Loading stock",
    "โหมดมืด": "Dark mode", "โหมดสว่าง": "Light mode", "เว็บไซต์บริษัท SWEEO": "SWEEO company website",
    "ผู้เยี่ยมชม": "Visitor", "ผู้บริหาร": "Executive", "คลังสินค้า": "Warehouse", "แอดมิน": "Admin", "เจ้าของ": "Owner", "ผู้ก่อตั้ง": "Founder",
    "เข้าสู่ระบบ": "Sign in", "บัญชี": "Account", "วิธีใช้": "Help", "คู่มือการใช้งาน": "User guide", "สารบัญ": "Table of contents", "กำลังโหลดคู่มือ": "Loading guide", "โหลดคู่มือไม่สำเร็จ ลองใหม่": "Could not load the guide. Retry", "ไม่พบเนื้อหาคู่มือสำหรับบัญชีนี้": "No guide is available for this account", "ยังไม่มีคู่มือภาษานี้ ระบบจึงแสดงภาษาไทย": "This guide is not available in English, so Thai is shown", "ส่งออก Excel": "Export Excel", "จัดการผู้ใช้": "Manage users", "เปลี่ยนรหัสผ่าน": "Change password", "ออกจากระบบ": "Sign out",
    "ติดตั้งแอป": "Install app", "ติดตั้งแอป SWEEO Stock": "Install SWEEO Stock", "เปิดระบบได้สะดวกจากหน้าจอหลัก": "Open the system quickly from your home screen",
    "รีเฟรชข้อมูล": "Refresh data", "เรียลไทม์ปกติ": "Realtime connected", "ออนไลน์": "Online", "กำลังเชื่อมต่อ": "Connecting", "กำลังเชื่อมต่อใหม่": "Reconnecting", "โหลดไม่สำเร็จ ลองใหม่": "Load failed. Retry",
    "ออฟไลน์": "Offline", "ออฟไลน์ — ไม่สามารถโหลดข้อมูลสต็อกล่าสุดได้": "Offline — the latest stock data is unavailable", "ไม่สามารถโหลดข้อมูลสต็อกล่าสุดได้ เชื่อมต่ออินเทอร์เน็ตแล้วลองใหม่": "The latest stock data is unavailable. Connect to the internet and retry.",
    "เปิดหน้านี้ด้วย Safari": "Open this page in Safari", "แตะปุ่มแชร์": "Tap Share", "เลือก “เพิ่มไปยังหน้าจอโฮม”": "Choose “Add to Home Screen”", "เปิดเมนูของ Chrome": "Open the Chrome menu", "เลือก “ติดตั้งแอป” หรือ “เพิ่มลงในหน้าจอหลัก”": "Choose “Install app” or “Add to Home screen”",
    "ชื่อผู้ใช้": "Username", "ชื่อผู้ใช้หรืออีเมล": "Username or email", "ชื่อผู้ใช้ (3–32 ตัวอักษรอังกฤษ/ตัวเลข)": "Username (3–32 Latin letters/numbers)", "ชื่อผู้ใช้/อีเมลหรือรหัสผ่านไม่ถูกต้อง": "Incorrect username/email or password",
    "ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง": "Incorrect username or password", "พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่": "Too many sign-in attempts. Please wait and try again", "เข้าสู่ระบบไม่สำเร็จ กรุณาลองอีกครั้ง": "Sign-in failed. Please try again",
    "ชื่อผู้ใช้นี้มีบัญชีแล้ว": "This username is already in use", "อีเมลหรือชื่อผู้ใช้นี้มีบัญชีแล้ว": "This email or username is already in use",
    "สต็อก": "Stock", "ประวัติรับเข้า/ส่งออก": "Stock movements", "รายการที่ถูกลบ": "Deleted entries", "บันทึกการเปลี่ยนแปลง": "Change log",
    "ตัวกรอง": "Filters", "มุมมองตาราง": "Table view", "มุมมองการ์ด": "Card view", "รายละเอียดเอกสาร": "Document details", "พอขาย": "Stock cover",
    "ตรวจสอบรายการ": "Review entries", "ตรวจสอบก่อนยืนยัน": "Review before confirming", "กลับไปแก้ไข": "Back to edit", "ยืนยัน": "Confirm",
    "รายการนี้จะส่งไปรออนุมัติ และยังไม่ตัดยอด": "This request will wait for approval. Stock is not deducted yet.", "รายการนี้จะตัดยอดสต็อกทันที": "This will deduct stock immediately.", "รายการนี้จะเพิ่มยอดสต็อกทันที": "This will add to stock immediately.",
    "รายละเอียดรับเข้า": "Receipt details", "รายละเอียดส่งออก": "Dispatch details", "ขอเบิก": "Request stock", "เบิกสินค้า": "Dispatch stock",
    "รออนุมัติ": "Pending approval", "คำขอของฉัน": "My requests", "ใบส่งของ": "Delivery notes", "ส่งคำขอเบิก": "Submit dispatch request", "ยกเลิกคำขอ": "Cancel request", "อนุมัติ": "Approve", "ปฏิเสธ": "Reject", "ปฏิเสธแล้ว": "Rejected", "อนุมัติแล้ว": "Approved", "ยกเลิก": "Cancelled",
    "ค้นหาเลขใบส่งของ ลูกค้า หรือวันที่": "Search delivery note, customer or date", "ค้นหาใบส่งของ": "Search delivery notes", "สถานะใบส่งของ": "Delivery note status", "ทุกสถานะ": "All statuses", "ไม่พบใบส่งของ": "No delivery notes found", "← กลับ": "← Back", "กำลังเตรียม…": "Preparing…", "กำลังเตรียม PDF…": "Preparing PDF…", "แชร์ / บันทึก PDF": "Share / Save PDF", "พิมพ์ / บันทึก PDF": "Print / Save PDF", "ดูใบส่งของฉบับร่าง": "View draft delivery note", "พิมพ์ใบส่งของ": "Print delivery note", "บันทึกสำเร็จ": "Saved successfully", "อนุมัติคำขอและตัดยอดเรียบร้อยแล้ว": "Request approved and stock deducted.", "เบิกสินค้าและตัดยอดเรียบร้อยแล้ว": "Stock dispatched and deducted.",
    "แชร์ PDF ไม่สำเร็จ เปิดหน้าพิมพ์แทน": "Could not share the PDF. Opening print instead.", "สร้าง PDF ไม่สำเร็จ กรุณาใช้การพิมพ์แทน": "Could not create the PDF. Please use print instead.",
    "แก้ไขคำขอเบิก": "Edit dispatch request", "บันทึกคำขอ": "Save request", "ไม่มีคำขอ": "No requests", "ไม่ระบุลูกค้า": "Customer not specified", "ไม่มีเลขเอกสาร": "No document number", "ส่งคำขอ": "Submit request", "ยืนยันเบิกและตัดยอด": "Confirm dispatch", "เบิกรายการนี้": "Dispatch this product", "ส่งคำขอเบิกรายการนี้": "Request this product",
    "คำขอจะถูกส่งไปรอผู้มีสิทธิ์อนุมัติ": "The request will wait for an authorized approver.", "รายการจะตัดยอดทันที": "Stock will be deducted immediately.", "จำนวนอนุมัติต้องเป็นจำนวนเต็มและไม่เกินจำนวนที่ขอ": "Approved quantity must be a whole number no greater than requested.", "ระบุเหตุผลที่ปฏิเสธ": "Enter a rejection reason", "ยกเลิกคำขอนี้?": "Cancel this request?", "บันทึกคำขอแล้ว": "Request saved.", "ส่งคำขอเบิกแล้ว": "Dispatch request submitted.",
    "ค้นหารุ่น รหัสสินค้า หรือสเปก": "Search model, product code or specification", "ค้นหาสินค้า": "Search products", "สถานะสต็อก": "Stock status",
    "ประเภทสินค้า": "Product type", "ทุกประเภท": "All types", "แผนก": "Department", "ทุกแผนก": "All departments", "เรียงลำดับ": "Sort by",
    "เรียงตามรายการเดิม": "Original order", "คงเหลือ มาก → น้อย": "Balance: high to low", "คงเหลือ น้อย → มาก": "Balance: low to high", "ขายต่อเดือน มากสุด": "Monthly sales: high to low", "ใกล้หมดก่อน": "Lowest cover first", "ซ่อนรายการที่คงเหลือ 0": "Hide zero balance",
    "เพิ่มสินค้าใหม่": "Add product", "ค้นหาลูกค้า เลขเอกสาร หรือรุ่น": "Search customer, document or model", "ค้นหาประวัติ": "Search movements",
    "เดือน": "Month", "ประเภทรายการ": "Movement type", "รับเข้าและส่งออก": "Receipts and dispatches", "เฉพาะส่งออก": "Dispatches only", "เฉพาะรับเข้า": "Receipts only",
    "บันทึกส่งออก": "Record dispatch", "บันทึกรับเข้า": "Record receipt", "ปิด": "Close", "ยกเลิก": "Cancel", "บันทึก": "Save", "ลบ": "Delete",
    "สำหรับพนักงานที่ได้รับบัญชีจากผู้ดูแลระบบ": "For team members with an account created by an administrator", "อีเมล": "Email", "รหัสผ่าน": "Password", "ลืมรหัสผ่าน ติดต่อผู้ดูแลระบบเพื่อรีเซ็ต": "Forgot your password? Contact an administrator to reset it.",
    "รหัสผ่านใหม่ (อย่างน้อย 8 ตัวอักษร)": "New password (at least 8 characters)", "ยืนยันรหัสผ่านใหม่": "Confirm new password", "บันทึกรหัสผ่าน": "Save password",
    "ผู้ก่อตั้งและเจ้าของสร้างบัญชีและกำหนดสิทธิ์ได้ โดยแก้บัญชีผู้ก่อตั้งไม่ได้": "Founders and Owners can create accounts and assign roles. The Founder account cannot be managed here.",
    "สร้างบัญชีสมาชิก": "Create team account", "ชื่อที่แสดง": "Display name", "สิทธิ์": "Role", "รหัสผ่านเริ่มต้น (8–128 ตัวอักษร)": "Initial password (8–128 characters)", "ยืนยันรหัสผ่าน": "Confirm password",
    "บัญชีจะใช้งานได้ทันที ไม่มีอีเมลเชิญ กรุณาแจ้งรหัสผ่านให้เจ้าของบัญชีด้วยช่องทางที่คุณเลือก": "The account is ready immediately. No invitation email is sent. Share the password privately with its owner.",
    "สร้างบัญชี": "Create account", "สมาชิกทีม": "Team members", "กำลังโหลดรายชื่อ": "Loading team members", "ตั้งรหัสผ่านสมาชิก": "Set member password", "รหัสผ่านใหม่ (8–128 ตัวอักษร)": "New password (8–128 characters)", "รหัสผ่านเดิมจะใช้ไม่ได้อีกต่อไป ระบบจะไม่ส่งอีเมล": "The old password will stop working. No email will be sent.",
    "วันที่": "Date", "เลขที่ INV / เอกสาร": "Invoice / document number", "ลูกค้า": "Customer", "แผนก / ประเภทงาน": "Department / job type", "เซลส์": "Salesperson", "หมายเหตุ": "Notes", "เพิ่มสินค้าอีกรายการ": "Add another product",
    "ปรับยอดตามการตรวจนับ": "Adjust to stock count", "จำนวนที่นับได้จริง": "Counted quantity", "วันที่นับ": "Count date", "เช่น นับซ้ำแล้ว ผู้นับ": "For example, recount completed and counted by", "บันทึกการปรับยอด": "Save adjustment",
    "รหัสสินค้า (Lot No.)": "Product code (Lot No.)", "รุ่น (Model No.)": "Model (Model No.)", "สเปก": "Specification", "ประเภท": "Type", "ที่เก็บ": "Storage location", "ยอดยกมา": "Opening balance", "ขายเฉลี่ยต่อเดือน": "Average monthly sales", "จุดสั่งผลิต (ROP)": "Reorder point (ROP)", "บันทึกข้อมูลสินค้า": "Save product",
    "ไม่ลบ": "Keep entry", "ลบรายการ": "Delete entry", "ลบรายการนี้": "Delete this entry", "ลบรายการออกจากคำขอเบิก": "Remove line from dispatch request", "เหตุผลที่ลบ": "Reason for removal", "ลบจากคำขอเบิก": "Remove from dispatch request", "รายการคำขอเบิก": "Dispatch request line", "ยืนยันลบรายการนี้และคืนยอดเข้าสต็อก?": "Remove this line and return its quantity to stock?", "เพิ่มสินค้าในใบที่อนุมัติแล้ว": "Add product to approved delivery note", "รายการใหม่จะรออนุมัติจากผู้มีสิทธิ์อีกบัญชี และยังไม่ตัดสต็อกจนกว่าจะอนุมัติ": "The new line waits for approval by another authorized account. Stock is not deducted until it is approved.", "ส่งรออนุมัติ": "Submit for approval", "อนุมัติเพิ่มสินค้า": "Approve addition", "ยกเลิกการเพิ่ม": "Cancel addition", "รออนุมัติเพิ่มสินค้า": "Addition pending approval", "มีรายการแก้ไขรออนุมัติ จึงยังพิมพ์ใบส่งของและจัดการ INV ไม่ได้": "A revision is pending approval, so the delivery note cannot be printed and INV cannot be changed yet.", "ขอเพิ่มสินค้า": "Requested addition", "ปฏิเสธเพิ่มสินค้า": "Rejected addition", "ยกเลิกเพิ่มสินค้า": "Cancelled addition", "ในใบส่งของ": " on delivery note",
    "รายการทั้งหมด": "All products", "ต้องสั่งผลิต": "Reorder needed", "ใกล้ถึงจุดสั่ง": "Near reorder point", "ปกติ": "Normal", "คงเหลือติดลบ": "Negative balance", "คงเหลือ": "Balance", "จุดสั่งผลิต": "Reorder point", "รับเข้า": "Receipt", "ส่งออก": "Dispatch", "ชิ้น": "units",
    "ยังไม่มีข้อมูลสินค้า": "No products yet", "กดเพิ่มสินค้าใหม่ หรือนำเข้าข้อมูลตามคู่มือ": "Add a product or import data using the setup guide.", "ยังไม่มีสินค้าที่แสดงได้": "No products to display.", "ไม่พบรายการที่ตรงกับเงื่อนไข": "No matching products", "ลองลบคำค้นหา เปลี่ยนประเภท หรือยกเลิกตัวกรองด้านบน": "Try another search or clear the filters.",
    "ทุกเดือน": "All months", "ไม่ระบุวันที่": "No date", "ไม่มีรายการในช่วงนี้": "No movements in this period", "เปลี่ยนเดือนหรือตัวกรองด้านบน": "Change the month or filters above.", "ไม่พบสินค้า": "No products found",
    "ยังไม่มีรายการที่ถูกลบ": "No deleted entries", "โหลดรายการเก่าเพิ่ม": "Load older changes", "ยังไม่มีการเปลี่ยนแปลงหลังเปิดใช้ log": "No changes have been logged yet", "ก่อน": "Before", "หลัง": "After", "แก้ไข": "Edit", "เพิ่ม": "Add", "สินค้า": "Product", "รายการรับเข้า/ส่งออก": "Movement",
    "รหัสสินค้า": "Product code", "สอบถามรายละเอียดเพิ่มเติมกับฝ่ายขาย": "Contact the sales team for more details.", "ส่งออกรายการนี้": "Dispatch this product", "แก้ไขข้อมูลสินค้า": "Edit product", "พอขายอีกประมาณ": "Estimated cover", "ลูกค้า / เอกสาร": "Customer / document", "ผู้บันทึก": "Recorded by", "เอกสาร": "Document", "รหัส": "Code",
    "ยังไม่มีรายการรับเข้าหรือส่งออกของสินค้านี้": "No movements for this product yet.", "รหัสนี้ไม่อยู่ในรายการสินค้า": "This code is not in the product list.", "รายการนี้ไม่ถูกนับเข้าสต็อกของสินค้าใด เพราะรหัสไม่ตรงกับรายการสินค้า": "This movement is excluded from stock balances because its code does not match a product.",
    "ค้นหารุ่นหรือรหัสสินค้า": "Search model or product code", "จำนวน": "Quantity", "หน่วย": "Unit", "เลือกสินค้า": "Choose a product", "ลบแถว": "Remove row", "รับจาก / แหล่งที่มา": "Received from / source", "เลขที่เอกสารรับเข้า": "Receipt document number",
    "สแกนรหัสสินค้า": "Scan product code", "สแกนรุ่นถัดไป": "Scan next model", "ลังละ": "Per carton", "ปิดกล้อง": "Close camera", "วางรหัสสินค้าหรือชื่อรุ่นให้อยู่ในกรอบ": "Place the product code or model inside the frame", "เปิดไฟฉาย": "Turn on flashlight", "ปิดไฟฉาย": "Turn off flashlight", "พิมพ์รหัสเอง": "Type code manually",
    "กำลังเปิดกล้อง…": "Opening camera…", "กำลังเตรียมระบบอ่านรหัส ครั้งแรกอาจใช้เวลาสักครู่": "Preparing the scanner. The first scan may take a moment.", "กำลังอ่านรหัสสินค้าและชื่อรุ่น…": "Reading product code and model…", "พบข้อมูลใกล้เคียง กรุณาเลือกสินค้า": "Similar products found. Choose a product.",
    "ยังไม่ชัดเจน เลือกสินค้าด้านล่างหรือเล็งกล้องใหม่": "The result is unclear. Choose a product below or aim again.", "ยังไม่พบรหัสสินค้า ลองขยับฉลากให้อยู่ในกรอบ": "No product code found. Move the label into the frame.", "โหลดระบบอ่านรหัสไม่สำเร็จ กรุณาพิมพ์รหัสเอง": "Could not load the scanner. Type the code manually.", "อ่านภาพไม่สำเร็จ กำลังลองใหม่": "Could not read the image. Retrying.",
    "เปิดกล้องไม่ได้ กรุณาอนุญาตใช้กล้องหรือพิมพ์รหัสเอง": "Could not open the camera. Allow camera access or type the code manually.", "อุปกรณ์ไม่รองรับไฟฉาย": "Flashlight is unavailable on this device.", "ไม่มีรหัส": "No code", "ไม่ระบุแผนก": "No department",
    "วันที่ส่งของ": "Delivery date", "วัตถุประสงค์": "Purpose", "ขายออก": "Sale", "สินค้าแถม": "Gift", "เคลม": "Claim", "อื่น ๆ": "Other", "ต้องนำกลับคืน": "Must be returned", "หมายเหตุรายการ": "Line notes", "คืน": "Return", "ไม่คืน": "No return", "พิมพ์ / บันทึก PDF": "Print / save PDF", "ดูใบส่งของฉบับร่าง": "View draft delivery note", "ฉบับเดิม": "Legacy request",
    "บันทึก INV": "Record invoice", "แสดงใบส่งของของลูกค้าทุกราย": "Show delivery notes of all customers", "เพิ่มเข้า INV เดิม": "Add to existing INV", "รายการรอเปิด INV": "Lines awaiting invoice", "รอเปิด INV": "Awaiting invoice", "รายการ INV": "Invoices", "รายการที่ไม่ต้องเปิด INV": "Lines with no invoice required", "เปลี่ยนเป็นรอ INV": "Move to awaiting invoice", "ผูกรายการที่ส่งของแล้วกับ INV จาก ERP": "Link delivered lines to an invoice from ERP", "เลขที่ INV": "Invoice number", "วันที่ INV": "Invoice date", "ลูกค้าใน INV ต่างจากใบส่งของที่เลือก กรุณาตรวจสอบก่อนบันทึก": "The invoice customer differs from the selected delivery note. Review before saving.", "เลือกรายการจากใบส่งของ": "Choose delivery-note lines", "กำหนด INV": "Assign invoice", "ไม่ต้องเปิด INV": "No invoice required", "รอ INV": "Awaiting invoice", "INV บางส่วน": "Partially invoiced", "ครบ": "Complete", "เลขอ้างอิงเดิม": "Legacy reference", "แก้ไข / เพิ่มรายการ": "Edit / add lines", "ยกเลิก INV": "Cancel invoice", "ถอด": "Detach", "ไม่มีรายการรอเปิด INV": "No lines awaiting invoice", "ยังไม่มี INV": "No invoices yet", "ไม่มีรายการที่ยังไม่ผูก INV ของลูกค้านี้": "No unlinked lines for this customer", "ใช้งาน": "Active",
    "ตัดสต็อกตามใบส่งของ ใส่ได้หลายรายการในเอกสารเดียว": "Dispatch stock against a delivery document. Add several products to one document.", "เพิ่มสต็อกจากการรับสินค้าเข้าคลัง": "Add stock received into the warehouse.",
    "แก้ไขข้อมูลสินค้า": "Edit product", "สินค้าที่ยังไม่มีในรายการ": "A product not yet in the list", "ยอดยกมาแก้ไม่ได้ ถ้าคงเหลือไม่ตรง ให้ใช้ปรับยอดตามการนับ ซึ่งจะเก็บประวัติไว้": "The opening balance cannot be edited. Use a stock count adjustment to correct the balance and keep a record.", "สินค้าใหม่ส่วนใหญ่ให้ยอดยกมาเป็น 0 แล้วบันทึกรับเข้าตามจริง": "For most new products, set the opening balance to 0 and record actual receipts.",
    "ใช้งาน": "Active", "ปิดใช้งาน": "Disabled", "สถานะ": "Status", "บันทึกสิทธิ์แล้ว": "Role saved", "ตั้งรหัสผ่าน": "Set password", "ยังไม่มีสมาชิกทีม": "No team members yet.", "คุณ": "You", "พนักงาน": "Team member", "Google Sheet": "Google Sheet",
    "บัญชีที่ไม่อยู่ในทีม": "Account outside the team", "ระบบ/ผู้ดูแลฐานข้อมูล": "System / database administrator", "ระบบ": "System", "ไม่ระบุ": "Unspecified", "(ไม่ทราบรุ่น)": "(Unknown model)", "(ไม่มีชื่อรุ่น)": "(Unnamed model)", "(สินค้าที่ไม่อยู่ในรายการ)": "(Product not in list)"
  };

  Object.assign(english, {
    "ภาพรวม": "Dashboard", "ข้อมูลล่าสุด": "Latest data", "รีเฟรช": "Refresh", "ข้อมูล ณ": "Data as of", "สัปดาห์เริ่ม": "Week starting",
    "สินค้าที่ควรสั่งผลิต": "Products to reorder", "ดูสต็อก": "View stock", "สินค้าส่งออกสูงสุดเดือนนี้": "Top dispatched products this month", "คำขอรออนุมัติ": "Requests awaiting approval", "ส่งออกสัปดาห์นี้": "Dispatched this week",
    "ไม่มีสินค้าที่ถึงจุดสั่งผลิต": "No products have reached their reorder point", "ยังไม่มีรายการส่งออกเดือนนี้": "No dispatches this month",
    "ลิงก์เชิญหมดอายุแล้ว กรุณาขอผู้ก่อตั้งส่งคำเชิญใหม่ แล้วเปิดลิงก์ใหม่ทันที": "The invitation link has expired. Ask the Founder for a new link and open it promptly.",
    "ลิงก์ยืนยันบัญชีใช้ไม่ได้ กรุณาขอผู้ก่อตั้งส่งคำเชิญใหม่": "This account link is invalid. Ask the Founder for a new one.",
    "บัญชีนี้ยังไม่ได้รับสิทธิ์ ติดต่อผู้ก่อตั้ง": "This account has no access. Contact the Founder.",
    "ตั้งรหัสผ่านของคุณ": "Set your password", "อีเมลหรือรหัสผ่านไม่ถูกต้อง": "Incorrect email or password", "เข้าสู่ระบบแล้ว": "Signed in", "ออกจากระบบแล้ว": "Signed out",
    "รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร": "Password must be at least 8 characters.", "รหัสผ่านสองช่องไม่ตรงกัน": "Passwords do not match.", "เปลี่ยนรหัสผ่านแล้ว": "Password changed.", "กรุณาเข้าสู่ระบบใหม่": "Please sign in again.",
    "สร้างบัญชีแล้ว แจ้งรหัสผ่านให้เจ้าของบัญชี": "Account created. Share the password with its owner.", "ตั้งรหัสผ่านแล้ว แจ้งรหัสใหม่ให้เจ้าของบัญชี": "Password set. Share the new password with its owner.",
    "โหลดข้อมูลล่าสุดไม่สำเร็จ กำลังแสดงข้อมูลชุดเดิม": "Could not load the latest data. Showing the previous version.", "โหลดข้อมูลไม่สำเร็จ": "Could not load stock data", "รีเฟรชหน้าแล้วลองใหม่": "Refresh the page and try again.",
    "บัญชีนี้ไม่มีสิทธิ์บันทึกข้อมูล ติดต่อผู้ดูแลระบบ": "This account cannot save data. Contact an administrator.", "หมดเวลาการเข้าสู่ระบบ ออกจากระบบแล้วเข้าใหม่": "Your session has expired. Sign out and sign in again.", "เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ ตรวจอินเทอร์เน็ตแล้วลองใหม่": "Cannot connect to the server. Check your connection and retry.", "บันทึกไม่สำเร็จ ลองอีกครั้ง": "Could not save. Please retry.",
    "หลังส่งออก": "After dispatch", "หลังรับเข้า": "After receipt", "ส่งออกเกินยอดคงเหลือ": "Dispatch exceeds available balance", "ใส่จำนวนเต็มที่มากกว่า 0 ให้ครบทุกบรรทัด": "Enter a positive whole number on every line.",
    "ใส่วันที่ก่อนบันทึก": "Enter a date before saving.", "เลือกสินค้าจากรายการที่ค้นหาให้ครบทุกบรรทัด": "Choose a product from the search results on every row.", "ใส่จำนวนที่มากกว่า 0 ให้ครบทุกบรรทัด": "Enter a quantity above 0 on every row.", "เพิ่มสินค้าอย่างน้อยหนึ่งรายการ": "Add at least one product.",
    "ใส่จำนวนที่นับได้ ระบบจะสร้างรายการปรับยอดให้เท่ากับยอดนับจริง": "Enter the counted quantity. The system will create an adjustment to match it.", "ยอดนับตรงกับระบบ ไม่ต้องปรับ": "Count matches the system. No adjustment is needed.", "ใส่จำนวนที่นับได้ (0 ขึ้นไป)": "Enter a counted quantity of 0 or more.", "ยอดตรงกันแล้ว ไม่ได้สร้างรายการปรับยอด": "Count matches. No adjustment was created.",
    "ใส่รหัส รุ่น หรือสเปกอย่างน้อยหนึ่งช่อง": "Enter a code, model or specification.", "บันทึกข้อมูลสินค้าแล้ว": "Product saved.", "เพิ่มสินค้าแล้ว": "Product added.", "บัญชีนี้ไม่มีสิทธิ์ลบรายการนี้": "This account cannot delete this entry.", "ลบรายการแล้ว": "Entry deleted.", "โหลดตัวสร้างไฟล์ Excel ไม่สำเร็จ": "Could not load the Excel exporter.", "โหลด log เก่าไม่สำเร็จ": "Could not load older changes.",
    "ยังไม่ได้ตั้งค่าการเชื่อมต่อ": "Connection is not configured", "ใส่ SUPABASE_URL และ SUPABASE_ANON_KEY ในไฟล์ config.js ตามคู่มือ README": "Set SUPABASE_URL and SUPABASE_ANON_KEY in config.js as described in the README.",
    "รายการ": "Entry", "ผู้ดูแลระบบ": "Administrator", "คงเหลือในระบบ": "System balance", "นับได้": "Counted", "จะบันทึกรับเข้าปรับยอด": "Will record a receipt adjustment of", "จะบันทึกส่งออกปรับยอด": "Will record a dispatch adjustment of", "ปรับยอดตามการตรวจนับ": "Stock count adjustment",
    "เชื่อมต่อ LINE": "Connect LINE", "ตั้งค่า LINE": "LINE settings", "เชื่อมบัญชีพนักงานกับ LINE ส่วนตัวเพื่อรับการแจ้งเตือน": "Connect your staff account to your personal LINE account for notifications.", "สร้างรหัสเชื่อมต่อ": "Create linking code", "สร้างรหัสใหม่": "Create a new code", "ยกเลิกการเชื่อมต่อ": "Disconnect", "เชื่อมต่อ LINE แล้ว": "LINE connected", "ยังไม่ได้เชื่อมต่อ LINE": "LINE is not connected", "เพิ่มเพื่อนใน LINE": "Add friend on LINE", "ผู้รับแจ้งเตือนคำขอใหม่": "New request notification recipients", "แจ้งผลอนุมัติหรือปฏิเสธกลับไปยังผู้ขอ": "Notify the requester of approval or rejection", "บันทึกการตั้งค่า LINE แล้ว": "LINE settings saved", "LINE เชื่อมแล้ว": "LINE connected", "LINE ยังไม่เชื่อม": "LINE not connected"
  });

  const dynamic = [
    [/^นับตามรายการ (.+)$/, "Counting list: $1"],
    [/^สินค้าทั้งหมดในแอป \(([\d,]+) รายการ\)$/, "All items in the app ($1)"],
    [/^([\d,]+) รายการ$/, "$1 items"],
    [/^ต่างจากแอป (.+)$/, "app differs by $1"],
    [/^สั่งเมื่อ (.+)$/, "Ordered $1"],
    [/^รอมาแล้ว ([\d,]+) วัน$/, "waiting $1 days"],
    [/^สั่งแล้ว รอของ ([\d,]+) ชิ้น$/, "Ordered, awaiting $1 pcs"],
    [/^ปิดรายการนี้ \(รับแล้ว ([\d,]+) จาก ([\d,]+) ชิ้น\) ระบุเหตุผล เช่น โรงงานยกเลิก หรือรับครบตามที่ตกลงแล้ว$/, "Close this line ($1 of $2 pcs received)? Give a reason, e.g. cancelled by the factory or finished as agreed"],
    [/^สินค้า ([\d,]+) รายการยังไม่มีในระบบ \((.+)\) จะบันทึกเป็นชื่อสินค้าไว้ก่อน และระบบจะไม่ปิดรายการนี้อัตโนมัติเมื่อของเข้า ยืนยัน\?$/, "$1 item(s) are not in the app yet ($2). They will be saved by name, and the app cannot close them automatically when goods arrive. Continue?"],
    [/^กำลังตรวจนับสต๊อก \((.+)\) งดรับเข้า เบิกจ่าย และรับคืนชั่วคราว จนกว่าจะยืนยันหรือยกเลิกรอบนับ$/, "Stock count in progress ($1): stock-in, dispatch and returns are paused until the count is confirmed or cancelled"],
    [/^วันที่นับ (.+)$/, "Count date $1"],
    [/^เปิดโดย (.+)$/, "Started by $1"],
    [/^ยังไม่นับ ([\d,]+) รายการ$/, "$1 not counted"],
    [/^เพิ่ม ([\d,.-]+) \/ ลด ([\d,.-]+) ชิ้น$/, "+$1 / −$2 pcs"],
    [/^ปรับยอดแล้ว ([\d,]+) รายการ$/, "Adjusted $1 items"],
    [/^ปรับยอดแล้ว ([\d,]+) รายการ ปิดรอบนับแล้ว$/, "Adjusted $1 items. Count closed"],
    [/^(.+) ยืนยันปรับยอดรอบนับแล้ว ปรับ ([\d,]+) รายการ$/, "$1 confirmed the count and adjusted $2 items. The count is closed"],
    [/^ยืนยันปรับยอดรอบนับแล้ว ปรับ ([\d,]+) รายการ$/, "The count was confirmed and $1 items adjusted. The count is closed"],
    [/^(.+) ยกเลิกรอบนับแล้ว$/, "$1 cancelled the count"],
    [/^โหลด (.+) ไม่สำเร็จ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่$/, "Could not load $1. Check the internet connection and try again"],
    [/^ยืนยันปรับยอด ([\d,]+) รายการที่ไม่ตรงระบบ \(เพิ่ม ([\d,.-]+) \/ ลด ([\d,.-]+) ชิ้น\) จากที่นับแล้ว ([\d,]+) รายการ; อีก ([\d,]+) รายการที่ยังไม่นับจะคงยอดเดิม แล้วปิดรอบนับ$/, "Adjust $1 items that differ from the system (+$2 / −$3 pcs) out of $4 counted? The $5 items not counted keep their balance. The count will then close."],
    [/^ต้นทุนต่อชิ้นจากรายงานอายุสินค้า (.*) · ยอดคงเหลือจากแอพ ณ ตอนนี้$/, "Unit cost from the inventory-age report $1 · balances from the app, live"],
    [/^([\d,]+) รุ่นที่มีต้นทุน$/, "$1 models with cost"],
    [/^รุ่นที่ยังไม่มีต้นทุน \(([\d,]+)\)$/, "Models without cost ($1)"],
    [/^แสดง ([\d,]+) รายการ$/, "Showing $1 items"],
    [/^ข้อมูล ณ (.+) · สัปดาห์เริ่ม (.+)$/, "Data as of $1 · Week starting $2"],
    [/^และอีก ([\d,]+) รายการ$/, "$1 more products"],
    [/^([\d,]+) รายการ\s+อัปเดต (.+?) น\.$/, "$1 products · Updated $2"],
    [/^แสดง ([\d,]+) จาก ([\d,]+) รายการ$/, "Showing $1 of $2 products"],
    [/^แสดง 300 รายการแรก พิมพ์คำค้นหาเพื่อกรองให้แคบลง$/, "Showing the first 300 products. Search to narrow the list."],
    [/^จุดสั่ง ([\d,.]+)$/, "Reorder at $1"],
    [/^ที่เก็บ (.+)$/, "Location: $1"],
    [/^([\d,]+) รายการ\s+ส่งออกรวม ([\d,.]+) ชิ้น\s+รับเข้ารวม ([\d,.]+) ชิ้น$/, "$1 movements · $2 units dispatched · $3 units received"],
    [/^([\d,]+) รายการที่ถูกลบ$/, "$1 deleted entries"],
    [/^แสดง ([\d,]+) การเปลี่ยนแปลง(ล่าสุด|ทั้งหมด) \(เริ่มเก็บตั้งแต่เปิดใช้ระบบบันทึก\)$/, (_, count, scope) => `Showing ${count} ${action[scope]} changes (since logging was enabled)`],
    [/^ลบเมื่อ (.+) โดย (.+)$/, "Deleted on $1 by $2"],
    [/^คงเหลือ ([\d,.]+)$/, "Balance: $1"],
    [/^([\d,.]+) ชิ้น$/, "$1 units"],
    [/^([\d,]+) คำขอ$/, "$1 requests"],
    [/^([\d,]+) ใบส่งของ$/, "$1 delivery notes"],
    [/^ขอ ([\d,.]+)$/, "Requested: $1"],
    [/^เหตุผล: (.+)$/, "Reason: $1"],
    [/^(.+) คงเหลือ ([\d,.]+) · พร้อมเบิก ([\d,.]+)$/, "$1 · Balance: $2 · Available: $3"],
    [/^หลังอนุมัติ ([\d,.]+)$/, "After approval: $1"],
    [/^พอขายอีกประมาณ$/, "Estimated cover"],
    [/^พอขายอีก ([\d,.]+) เดือน$/, "About $1 months remaining"],
    [/^([\d,.]+) เดือน$/, "$1 months"],
    [/^ลบรายการ(รับเข้า|ส่งออก) ([\d,.]+) ชิ้น$/, (_, kind, qty) => `Delete ${action[kind]} of ${qty} units`],
    [/^(.+)\s+ยอดคงเหลือของสินค้านี้จะเปลี่ยนตาม ระบบเก็บประวัติการลบไว้$/, "$1 · This product's balance will change. The deletion is logged."],
    [/^รหัสนี้ใช้กับ (.+) แล้ว กดบันทึกอีกครั้งถ้าตั้งใจใช้ซ้ำ$/, "This code is already used by $1. Save again to confirm the duplicate."],
    [/^ปิดการใช้งาน (.+)\?$/, "Disable $1?"],
    [/^สิทธิ์ของ (.+)$/, "Role of $1"],
    [/^ชื่อผู้ใช้ของ (.+)$/, "Username of $1"],
    [/^สถานะของ (.+)$/, "Status of $1"],
    [/^เกิน (\d+) วัน ([\d,]+) รายการ$/, "Over $1 days: $2 lines"],
    [/^เกิน (\d+) วัน$/, "Over $1 days"],
    [/^([\d,.]+) รายการ$/, "$1 entries"],
    [/^สเกลคงเหลือ ([\d,.]+)\+$/, "Balance scale $1+"]
  ];
  dynamic.push(
    [/^บันทึก(ส่งออก|รับเข้า)แล้ว ([\d,]+) รายการ$/, (_, kind, count) => `${action[kind]} recorded: ${count} entries`],
    [/^(.+)\s+คงเหลือในระบบ ([\d,.]+)$/, "$1 · System balance: $2"],
    [/^ปรับยอดแล้ว คงเหลือ ([\d,.]+)$/, "Adjustment saved. Balance: $1"],
    [/^(.+) คงเหลือ ([\d,.]+)$/, "$1 · Balance: $2"],
    [/^(.+) คงเหลือ$/, "$1 · Balance"],
    [/^บันทึกไม่สำเร็จ: (.+)$/, "Could not save: $1"],
    [/^เข้าสู่ระบบไม่สำเร็จ: (.+)$/, "Could not sign in: $1"],
    [/^เปลี่ยนรหัสผ่านไม่สำเร็จ: (.+)$/, "Could not change password: $1"],
    [/^จัดการผู้ใช้ไม่สำเร็จ \((\d+)\)$/, "Could not manage users ($1)"],
    [/^(เพิ่ม|แก้ไข|ลบ|ลบรายการ)(สินค้า|รายการรับเข้า\/ส่งออก): (.+)$/, (_, verb, entity, model) => `${action[verb]} ${action[entity]}: ${model}`],
    [/^(.+)\s+คงเหลือ ([\d,.]+)\s+(.+)$/, "$1 · Balance: $2 · $3"]
  );
  const action = { "รับเข้า": "receipt", "ส่งออก": "dispatch", "ล่าสุด": "latest", "ทั้งหมด": "total", "เพิ่ม": "Add", "แก้ไข": "Edit", "ลบ": "Delete", "ลบรายการ": "Delete movement", "สินค้า": "product", "รายการรับเข้า/ส่งออก": "movement" };
  function translate(value) {
    const raw = String(value);
    const trimmed = raw.trim();
    if (lang === "th" || !trimmed || !/[ก-๙]/.test(trimmed)) return raw;
    const dictionary = lang === "zh-TW" ? window.SWEEO_ZH_TW : english;
    let result = dictionary[trimmed];
    if (!result) {
      for (const [pattern, replacement] of (lang === "zh-TW" ? window.SWEEO_ZH_TW_DYNAMIC : dynamic)) {
        const match = trimmed.match(pattern);
        if (match) { result = trimmed.replace(pattern, replacement); break; }
      }
    }
    if (!result && lang === "zh-TW" && / [·|] /.test(trimmed)) {
      result = trimmed.split(/( [·|] )/).map(part => / [·|] /.test(part) ? part : translate(part)).join("");
    }
    if (!result) return raw;
    return raw.replace(trimmed, result);
  }
  window.SWEEO_I18N.translate = translate;

  const attrs = ["placeholder", "aria-label", "title"];
  function walk(root) {
    if (root.nodeType === Node.TEXT_NODE) {
      if (root.parentElement?.closest("script,style,pre,code,[data-no-translate]")) return;
      const next = translate(root.nodeValue);
      if (next !== root.nodeValue) root.nodeValue = next;
      return;
    }
    if (root.nodeType !== Node.ELEMENT_NODE) return;
    if (root.matches("script,style,pre,code,[data-no-translate]")) return;
    for (const attr of attrs) if (root.hasAttribute(attr)) {
      const old = root.getAttribute(attr), next = translate(old);
      if (old !== next) root.setAttribute(attr, next);
    }
    for (const child of root.childNodes) walk(child);
  }

  const button = document.getElementById("langSwitch");
  button.value = lang;
  const languageLabel = { th: "เลือกภาษา", en: "Language", "zh-TW": "選擇語言" }[lang];
  button.setAttribute("aria-label", languageLabel);
  button.title = languageLabel;
  button.addEventListener("change", () => {
    localStorage.setItem("sweeo-language", button.value);
    location.reload();
  });
  if (lang !== "th") {
    walk(document.body);
    new MutationObserver(mutations => {
      for (const change of mutations) {
        if (change.type === "characterData") walk(change.target);
        else if (change.type === "attributes") walk(change.target);
        else for (const added of change.addedNodes) walk(added);
      }
    }).observe(document.body, { childList: true, characterData: true, subtree: true, attributes: true, attributeFilter: attrs });
  }
})();
