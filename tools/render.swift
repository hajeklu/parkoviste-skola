import Foundation
import PDFKit
import AppKit
let args = CommandLine.arguments
let url = URL(fileURLWithPath: args[1]); let out = args[2]; let dpi = Double(args[3])!
guard let doc = PDFDocument(url: url), let page = doc.page(at: 0) else { exit(1) }
let box = page.bounds(for: .mediaBox)
let rot = page.rotation
var w = box.width, h = box.height
if rot % 180 != 0 { swap(&w, &h) }
let s = dpi/72.0
let W = Int(w*s), H = Int(h*s)
let cs = CGColorSpaceCreateDeviceRGB()
let ctx = CGContext(data: nil, width: W, height: H, bitsPerComponent: 8, bytesPerRow: 0, space: cs, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
ctx.setFillColor(CGColor(red:1,green:1,blue:1,alpha:1)); ctx.fill(CGRect(x:0,y:0,width:W,height:H))
ctx.interpolationQuality = .high
ctx.scaleBy(x: s, y: s)
page.draw(with: .mediaBox, to: ctx)
let img = ctx.makeImage()!
let rep = NSBitmapImageRep(cgImage: img)
try! rep.representation(using: .png, properties: [:])!.write(to: URL(fileURLWithPath: out))
print(W, H)
