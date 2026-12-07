import {Coord, Direction, Vector} from '../../../math'
import {DOMUtils} from '../../../utils'
import {barrierDOMReading, barrierDOMWriting} from 'lupos'
import {AnchorAligner} from '../anchor-aligner'
import {getAnchorPointAt, getGapTranslate, getRelativeAnchorPointAt} from './position-gap-parser'
import {computeReAnchoredOrTargetedRect} from './target-aligner'


/** Includes target and triangle position. */
export interface PositionComputed {
	anchorFaceDirection: Direction
	anchorDirection: Direction
	targetDirection: Direction
	anchor: {
		rect: DOMRect
	},
	target: {
		rect: DOMRect
		flipped: {x: boolean, y: boolean}

		/** Limit target height to make content fully visible according to overflow. */
		limitHeight: number | null

		/** Position in viewport origin. */
		position: Vector

		/** 
		 * If need to transform from viewport position to absolute origin relative to offset parent.
		 * It's the translate transform for the `position`.
		 */
		absolutePositionOffset: Vector | null
	}
	triangle: {
		inset: {
			top: string
			right: string
			bottom: string
			left: string
		}
		transform: string
	} | null
}


/** 
 * To computed target and triangle position.
 * Ensure to barrier DOM Reading before calling it.
 */
export class PositionComputer {
	
	private aligner: AnchorAligner
	private target: HTMLElement
	private triangle: HTMLElement | undefined
	private anchorRect: DOMRect
	private targetRect: DOMRect
	private reTargetedRect: DOMRect
	private triangleRelRect: DOMRect | null
	private targetBorderTop: number
	private targetBorderLeft: number

	/** Vertical padding and borders excluded from a content-box CSS max-height. */
	private heightInsets: number

	constructor(aligner: AnchorAligner, anchorRect: DOMRect, anchorRectToAlign: DOMRect = anchorRect) {
		this.aligner = aligner
		this.target = aligner.target
		this.triangle = aligner.options.triangle

		let reAnchor = this.aligner.options.reAnchor
		let parental = typeof reAnchor === 'object' && !Array.isArray(reAnchor) && reAnchor?.parental === true
		
		this.anchorRect = computeReAnchoredOrTargetedRect(
			anchorRect,
			anchorRectToAlign,
			this.aligner.anchorFaceDirection.hvDirection,
			this.aligner.reAnchorExpanded,
			parental
		)

		this.targetRect = aligner.target.getBoundingClientRect()
		this.reTargetedRect = this.computeReTargetedRect()

		this.triangleRelRect = this.getTriangleRelRect()

		let targetStyle = getComputedStyle(aligner.target)
		this.targetBorderTop = parseFloat(targetStyle.borderTopWidth)
		this.targetBorderLeft = parseFloat(targetStyle.borderLeftWidth)
		this.heightInsets = targetStyle.boxSizing === 'border-box' ? 0
			: (parseFloat(targetStyle.paddingTop) || 0) + (parseFloat(targetStyle.paddingBottom) || 0)
				+ (this.targetBorderTop || 0) + (parseFloat(targetStyle.borderBottomWidth) || 0)
	}

	/** Must after setting `this.targetRect`. */
	private computeReTargetedRect(): DOMRect {
		let reTargeted = this.aligner.reTargeted
		if (reTargeted === this.aligner.target) {
			return this.targetRect
		}
		else {
			let reRect = reTargeted.getBoundingClientRect()
			
			return computeReAnchoredOrTargetedRect(
				this.targetRect,
				reRect,
				this.aligner.anchorFaceDirection.hvDirection,
				this.aligner.reTargetExpanded
			)
		}
	}

	/** Get triangle rect based on target origin. */
	private getTriangleRelRect(): DOMRect | null {
		if (!this.triangle) {
			return null
		}

		let triangleRect = this.triangle.getBoundingClientRect()

		// Translate by target rect position to become relative.
		let rect = new DOMRect(
			triangleRect.x - this.targetRect.x,
			triangleRect.y - this.targetRect.y,
			triangleRect.width,
			triangleRect.height
		)

		// Eliminate previous alignment transform.
		if (this.aligner.options.fixedTriangle) {
			let match = this.triangle.style.transform.match(/translate(X|Y)\((-?\d+)px\)/)
			if (match) {
				let px = parseInt(match[2])
				if (match[1] === 'X') {
					rect.x -= px
				}
				else {
					rect.y -= px
				}
			}
		}

		return rect
	}

	/** 
	 * Align target after known both rects.
	 * Note normally all internal methods should not write dom properties.
	 */
	async compute(applyHeightLimit: (height: number) => void): Promise<PositionComputed> {
		let computed: PositionComputed = {
			anchorFaceDirection: this.aligner.anchorFaceDirection,
			anchorDirection: this.aligner.anchorDirection,
			targetDirection: this.aligner.targetDirection,
			anchor: {
				rect: this.anchorRect,
			},
			target: {
				rect: this.targetRect,
				flipped: {x: false, y: false},
				limitHeight: null,
				position: new Vector(),
				absolutePositionOffset: this.getAbsoluteLayoutOffset(this.target, this.aligner.anchor),
			},
			triangle: null,
		}

		// Do target alignment.
		// May write and read dom properties.
		await this.doTargetAlignment(computed, applyHeightLimit)

		// Align `triangle` element.
		if (this.triangle) {
			this.alignTriangle(computed)
		}
		
		// Target rect may be reset when aligning.
		computed.target.rect = this.targetRect

		return computed
	}

	/** Get offset to convert fixed position to absolute position. */
	private getAbsoluteLayoutOffset(target: HTMLElement, anchor: Element | null) {
		let targetInAbsolutePosition = DOMUtils.getStyleValue(target, 'position') === 'absolute'

		// For absolute layout content, convert x, y to absolute position.
		if (targetInAbsolutePosition
			&& anchor !== document.body
			&& anchor !== document.documentElement
		) {
			let offset = new Vector()
			let offsetParent = target.offsetParent as HTMLElement

			// If we use body's top position, it will cause a bug when body has a margin top (even from margin collapse).
			if (offsetParent) {
				let parentRect = offsetParent.getBoundingClientRect()
				offset.x -= parentRect.left
				offset.y -= parentRect.top
			}

			return offset
		}

		return null
	}

	/** 
	 * Do alignment from target to anchor for once.
	 * It outputs alignment position to `targetRect`.
	 */
	private async doTargetAlignment(computed: PositionComputed, applyHeightLimit: (height: number) => void) {
		let targetPoint = this.getTargetRelativeAnchorPoint(computed.targetDirection)
		let anchorPoint = this.getAnchorAbsoluteAnchorPoint(computed.anchorDirection)

		computed.target.position = this.getPositionByAnchors(targetPoint, anchorPoint, computed.targetDirection, computed.anchorDirection)

		// Handle vertical alignment.
		this.alignTargetVertical(computed)

		// If target's height changed, may also cause width get changed.
		// So force re-layout here.
		if (computed.target.limitHeight !== null) {

			await barrierDOMWriting()
			applyHeightLimit(computed.target.limitHeight)

			// Barrier DOM Reading here.
			await barrierDOMReading()
			this.targetRect = this.target.getBoundingClientRect()
			this.reTargetedRect = this.computeReTargetedRect()

			targetPoint = this.getTargetRelativeAnchorPoint(computed.targetDirection)

			if (computed.target.flipped) {
				anchorPoint = this.getAnchorAbsoluteAnchorPoint(computed.anchorDirection)
			}

			computed.target.position = this.getPositionByAnchors(targetPoint, anchorPoint, computed.targetDirection, computed.anchorDirection)
		}

		// Handle horizontal alignment.
		this.alignTargetHorizontal(computed)
	}

	/** Get relative anchor position in the origin of target. */
	private getTargetRelativeAnchorPoint(targetDirection: Direction): Coord {
		let point = getRelativeAnchorPointAt(this.targetRect, this.reTargetedRect, targetDirection)
		return point
	}

	/** Get absolute position of anchor in the origin of scrolling page. */
	private getAnchorAbsoluteAnchorPoint(anchorDirection: Direction): Coord {
		let point = getAnchorPointAt(this.anchorRect, anchorDirection)
		return point
	}

	/** Get position by two anchors. */
	private getPositionByAnchors(anchorT: Coord, anchorA: Coord, targetDirection: Direction, anchorDirection: Direction): Vector {
		let position = new Vector(anchorA.x - anchorT.x, anchorA.y - anchorT.y)
		let gapTranslate = getGapTranslate(anchorDirection, targetDirection, this.aligner.gaps)

		position.addSelf(gapTranslate)

		return position
	}

	/** 
	 * Do vertical alignment, will modify `targetRect`.
	 * It outputs alignment position to `targetRect`.
	 */
	private alignTargetVertical(computed: PositionComputed) {
		let flipDirection = this.aligner.options.flipDirection
		let canFlip = flipDirection === 'auto' || flipDirection === 'vertical'

		// Now transform origin to exclude edge gaps.
		let dt = this.aligner.edgeGaps.top
		let db = this.aligner.edgeGaps.bottom
		let y = computed.target.position.y - dt
		let dh = document.documentElement.clientHeight - dt - db
		let spaceTop = this.anchorRect.top - dt
		let spaceBottom = dh - (this.anchorRect.bottom - dt)
		let heightLimited = false
		let h = this.targetRect.height

		// Not enough space at top side, switch to bottom.
		if ((computed.anchorFaceDirection === Direction.Top
			|| computed.anchorFaceDirection === Direction.Center
				&& computed.anchorDirection.vertical === Direction.Top
			)
			&& canFlip
		) {

			// If ever flipped, next time will also prefer flipping.
			let shouldFlip = this.aligner.flipped.y && spaceBottom > spaceTop
				|| y < 0 && spaceBottom > spaceTop * 1.2

			if (shouldFlip) {
				y = (this.anchorRect.bottom - dt) + this.aligner.gaps.bottom
				this.flipDirections(computed, Direction.Bottom)
			}
		}

		// Not enough space at bottom side, switch to top.
		else if ((computed.anchorFaceDirection === Direction.Bottom
			|| computed.anchorFaceDirection === Direction.Center
				&& computed.anchorDirection.vertical === Direction.Bottom
			)
			&& canFlip
		) {
			let shouldFlip = this.aligner.flipped.y && spaceTop > spaceBottom
				|| y + h > dh && spaceTop > spaceBottom * 1.2

			if (shouldFlip) {
				y = (this.anchorRect.top - dt) - this.aligner.gaps.top - h
				this.flipDirections(computed, Direction.Top)
			}
		}

		// Limit element height if has not enough space.
		if (this.aligner.options.stickToEdges) {
			if (y < 0) {
				y = 0

				if (computed.anchorFaceDirection === Direction.Top) {
					h = spaceTop - this.aligner.gaps.top
					heightLimited = true
				}
			}
			else if (y + h > dh) {
				if (computed.anchorFaceDirection === Direction.Bottom) {
					h = spaceBottom - this.aligner.gaps.bottom
					heightLimited = true
				}
				else {
					y = dh - h
				}
			}

			// Higher than document.
			else if (this.targetRect.height > dh) {
				y = 0
				h = dh
				heightLimited = true
			}
		}

		// Apply limited height.
		if (heightLimited) {
			computed.target.limitHeight = Math.max(0, h - this.heightInsets)
		}

		// Now transform to original origin.
		computed.target.position.y = y + dt
	}

	/** Flip align directions. */
	private flipDirections(computed: PositionComputed, toDirection: Direction) {

		// Note here if align top-right, and both should flip,
		// then after vertical flip, face direction is not Center
		// any more, which means have no need to flip at horizontal.
		computed.anchorFaceDirection = toDirection

		if (toDirection.beVertical) {
			computed.target.flipped.y = true
		}
		else {
			computed.target.flipped.x = true
		}

		if (toDirection.beHorizontal) {
			computed.anchorDirection = computed.anchorDirection.vertical.joinWith(toDirection)
			computed.targetDirection = computed.targetDirection.vertical.joinWith(toDirection.opposite)
		}
		else {
			computed.anchorDirection = computed.anchorDirection.horizontal.joinWith(toDirection)
			computed.targetDirection = computed.targetDirection.horizontal.joinWith(toDirection.opposite)
		}
	}

	/** 
	 * Do horizontal alignment.
	 * It outputs alignment position to `targetRect`.
	 */
	private alignTargetHorizontal(computed: PositionComputed) {
		let flipDirection = this.aligner.options.flipDirection
		let canFlip = flipDirection === 'auto' || flipDirection === 'horizontal'
		
		// Now transform origin to exclude edge gaps.
		let dl = this.aligner.edgeGaps.left
		let dr = this.aligner.edgeGaps.right
		let x = computed.target.position.x - dl
		let dw = document.documentElement.clientWidth - dl - dr
		let spaceLeft = this.anchorRect.left - dl
		let spaceRight = dw - (this.anchorRect.right - dl)
		let w = this.targetRect.width

		// Not enough space at left side.
		if ((computed.anchorFaceDirection === Direction.Left
			|| computed.anchorFaceDirection === Direction.Center
				&& computed.anchorDirection.horizontal === Direction.Left
			)
			&& canFlip
		) {
			let shouldFlip = this.aligner.flipped.x && spaceRight > spaceLeft
				|| x < 0 && spaceRight > spaceLeft * 1.2

			if (shouldFlip) {
				x = (this.anchorRect.right - dl) + this.aligner.gaps.right
				computed.target.position.x = this.anchorRect.right
				this.flipDirections(computed, Direction.Right)
			}
		}

		// Not enough space at right side.
		else if ((computed.anchorFaceDirection === Direction.Right
			|| computed.anchorFaceDirection === Direction.Center
				&& computed.anchorDirection.horizontal === Direction.Right
			)
			&& canFlip
		) {
			let shouldFlip = this.aligner.flipped.x && spaceLeft > spaceRight
				|| x > dw - w && spaceLeft > spaceRight * 1.2

			if (shouldFlip) {
				x = (this.anchorRect.left - dl) - this.aligner.gaps.left - w
				this.flipDirections(computed, Direction.Left)
			}
		}

		// Handle sticking to edges.
		if (this.aligner.options.stickToEdges) {

			// Move left a little to become fully visible.
			if (x + w > dw) {
				let gap = x + w - dw
				x -= gap

				// Target wider than document, balance 
				if (x < 0) {
					x /= 2
				}
			}

			// Move right a little to become fully visible.
			else if (x < 0) {
				let gap = -x
				x += gap

				if (x > dw) {
					x -= (x - dw) / 2
				}
			}
		}

		// Now transform to original origin.
		computed.target.position.x = x + dl
	}

	/** Align `triangle` relative to target. */
	private alignTriangle(computed: PositionComputed) {
		let fixedTriangle = this.aligner.options.fixedTriangle
		let triangleRelRect = this.triangleRelRect!
		let transforms: string[] = []

		computed.triangle = {
			inset: {
				top: '',
				left: '',
				right: '',
				bottom: '',
			},
			transform: '',
		}

		if (computed.anchorFaceDirection.beVertical) {
			let x = this.computeTrianglePosition(
				this.targetRect.width,
				this.anchorRect.width, this.anchorRect.x - computed.target.position.x,
				triangleRelRect.width, triangleRelRect.x,
				this.targetBorderLeft,
				computed
			)

			x = Math.round(x)
			transforms.push(`translateX(${x}px)`)
		}
		else if (computed.anchorFaceDirection.beHorizontal) {
			let y = this.computeTrianglePosition(
				this.targetRect.height,
				this.anchorRect.height, this.anchorRect.y - computed.target.position.y,
				triangleRelRect.height, triangleRelRect.y,
				this.targetBorderTop,
				computed
			)

			y = Math.round(y)
			transforms.push(`translateY(${y}px)`)
		}

		let triangleShouldFlip = computed.target.flipped.x || computed.target.flipped.y
		if (triangleShouldFlip) {
			if (computed.anchorFaceDirection.beHorizontal) {
				transforms.push('scaleX(-1)')
			}
			else {
				transforms.push('scaleY(-1)')
			}
		}
			
		if (computed.anchorFaceDirection === Direction.Top) {
			computed.triangle.inset.top = 'auto'
			computed.triangle.inset.bottom = -triangleRelRect.height + 'px'
			computed.triangle.inset.left = fixedTriangle ? '' : '0'
		}
		else if (computed.anchorFaceDirection === Direction.Bottom) {
			computed.triangle.inset.top = -triangleRelRect.height + 'px'
			computed.triangle.inset.bottom = 'auto'
			computed.triangle.inset.left = fixedTriangle ? '' : '0'
		}
		else if (computed.anchorFaceDirection === Direction.Left) {
			computed.triangle.inset.left = 'auto'
			computed.triangle.inset.right = -triangleRelRect.width + 'px'
			computed.triangle.inset.top = fixedTriangle ? '' : '0'
		}
		else if (computed.anchorFaceDirection === Direction.Right) {
			computed.triangle.inset.left = -triangleRelRect.width + 'px'
			computed.triangle.inset.right = 'auto'
			computed.triangle.inset.top = fixedTriangle ? '' : '0'
		}

		computed.triangle.transform = transforms.join(' ')
	}

	/**
	 * Compute triangle position.
	 * All coordinates based on target origin.
	 */
	private computeTrianglePosition(
		targetW: number,
		anchorW: number, anchorX: number,
		triangleW: number, triangleX: number,
		borderW: number,
		computed: PositionComputed
	) {
		let x: number = 0

		// In fixed position.
		if (this.aligner.options.fixedTriangle) {
			x = triangleX

			// If align to anchor left, will adjust triangle by anchor edges.
			if (!computed.anchorDirection.beStraight) {
				let anchorDirectionSecondary = computed.anchorDirection.exclude(computed.anchorFaceDirection)
				if (anchorDirectionSecondary === Direction.Left || anchorDirectionSecondary === Direction.Top) {
					x += anchorX
				}
				else {
					x += targetW - (anchorX + anchorW)
				}
			}
		}

		// Align with center of collapse edges of anchor and target.
		else if (computed.anchorDirection.beStraight && computed.targetDirection.beStraight) {
			x = (Math.max(0, anchorX) + Math.min(targetW, anchorX + anchorW)) / 2 - triangleW / 2
		}

		// Align with center of target, normally.
		else if (computed.targetDirection.beStraight) {
			x = targetW / 2 - triangleW / 2
		}

		// Align with center of anchor.
		else if (computed.anchorDirection.beStraight) {
			x = anchorX + anchorW / 2 - triangleW / 2
		}

		// Align non-center to non-center, also choose narrower one.
		else {
			if (targetW <= anchorW) {
				x = targetW / 2 - triangleW / 2
			}
			else {
				x = anchorX + anchorW / 2 - triangleW / 2
			}
		}

		// Limit to the intersect edge of content and anchors.
		let minX = Math.max(0, anchorX - triangleW / 2)
		let maxX = Math.min(targetW - triangleW / 2, anchorX + anchorW - triangleW / 2)

		x = Math.max(x, minX)
		x = Math.min(x, maxX)

		x -= borderW

		// Exclude default styled position from fixed triangle.
		if (this.aligner.options.fixedTriangle) {
			x -= triangleX
		}

		return x
	}
}
