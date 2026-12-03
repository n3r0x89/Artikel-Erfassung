from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.pdfgen import canvas
W,H=A4
c=canvas.Canvas("Messblatt A4.pdf",pagesize=A4)
c.setTitle("Artikel-Messblatt A4")
def Y(y): return H-y*mm  # page mm from top -> pdf
def rect(x,y,w,h,fill=1,stroke=0): c.rect(x*mm,Y(y+h),w*mm,h*mm,fill=fill,stroke=stroke)
# markers (centers)
M=[(14,14),(196,14),(14,283),(196,283)]
for cx,cy in M:
    c.setFillGray(0); rect(cx-7,cy-7,14,14)
    c.setFillGray(1); rect(cx-5,cy-5,10,10)
    c.setFillGray(0); rect(cx-3,cy-3,6,6)
# area
ax,ay,aw,ah=10,25,190,247
c.setStrokeColorRGB(.74,.74,.74); c.setLineWidth(0.5)
for i in range(0,aw+1,10): c.line((ax+i)*mm,Y(ay),(ax+i)*mm,Y(ay+ah))
for j in range(0,ah+1,10): c.line(ax*mm,Y(ay+j),(ax+aw)*mm,Y(ay+j))
c.setStrokeColorRGB(.6,.6,.6); c.setLineWidth(0.6); c.rect(ax*mm,Y(ay+ah),aw*mm,ah*mm,fill=0,stroke=1)
# header
c.setFillGray(0); c.setFont("Helvetica-Bold",12); c.drawString(26*mm,Y(13),"Artikel-Messblatt")
c.setFont("Helvetica",7.5)
c.drawString(26*mm,Y(18.5),"Mit 100 % / „Tatsächliche Größe“ drucken · Teil in die Fläche legen · alle 4 Ecken mitfotografieren")
# control bar
bx,by=24,284
c.setStrokeGray(0); c.setLineWidth(0.8); c.line(bx*mm,Y(by),(bx+100)*mm,Y(by))
for k in range(11):
    t=2.2 if k%5==0 else 1.2
    c.line((bx+k*10)*mm,Y(by-t),(bx+k*10)*mm,Y(by+t))
c.setFont("Helvetica",6.5)
c.drawString((bx+103)*mm,Y(by+1),"Kontrolle: genau 100 mm? Sonst in der App eintragen.")
c.save()
